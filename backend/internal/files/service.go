package files

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"mime"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

var (
	ErrInvalid     = errors.New("invalid file path")
	ErrConflict    = errors.New("file already exists")
	ErrUnsupported = errors.New("unsupported file type")
)

const PageSize = 200
const copyStagingPrefix = ".glass-copy-"

type Entry struct {
	Name       string    `json:"name"`
	Path       string    `json:"path"`
	Kind       string    `json:"kind"`
	Size       int64     `json:"size"`
	ModifiedAt time.Time `json:"modifiedAt"`
	Mode       string    `json:"mode"`
	MimeType   string    `json:"mimeType,omitempty"`
}

type Listing struct {
	Path       string  `json:"path"`
	Entries    []Entry `json:"entries"`
	NextOffset *int    `json:"nextOffset,omitempty"`
}

type Location struct {
	Name string `json:"name"`
	Path string `json:"path"`
	Kind string `json:"kind"`
}

type DirectorySize struct {
	Bytes   int64 `json:"bytes"`
	Files   int   `json:"files"`
	Folders int   `json:"folders"`
	Partial bool  `json:"partial"`
}

func (s *Service) Size(ctx context.Context, requestPath string) (DirectorySize, error) {
	relative, err := clean(requestPath)
	if err != nil {
		return DirectorySize{}, err
	}
	info, err := s.root.Lstat(relative)
	if err != nil {
		return DirectorySize{}, err
	}
	if !info.IsDir() {
		return DirectorySize{}, ErrInvalid
	}
	result := DirectorySize{}
	var walk func(string, int)
	walk = func(directory string, depth int) {
		if depth > 32 || result.Files+result.Folders >= 20000 || ctx.Err() != nil {
			result.Partial = true
			return
		}
		folder, openErr := s.root.Open(directory)
		if openErr != nil {
			result.Partial = true
			return
		}
		defer folder.Close()
		for {
			items, readErr := folder.ReadDir(256)
			if readErr != nil && !errors.Is(readErr, io.EOF) {
				result.Partial = true
				return
			}
			for _, item := range items {
				if result.Files+result.Folders >= 20000 || ctx.Err() != nil {
					result.Partial = true
					return
				}
				child := path.Join(directory, item.Name())
				metadata, statErr := s.root.Lstat(child)
				if statErr != nil {
					result.Partial = true
					continue
				}
				if metadata.IsDir() {
					result.Folders++
					walk(child, depth+1)
				} else if metadata.Mode().IsRegular() {
					result.Files++
					result.Bytes += metadata.Size()
				}
			}
			if errors.Is(readErr, io.EOF) {
				return
			}
		}
	}
	walk(relative, 0)
	return result, nil
}

type Service struct {
	root      *os.Root
	rootPath  string
	publishMu sync.Mutex
}

func New(rootPath string) (*Service, error) {
	if !path.IsAbs(rootPath) {
		return nil, fmt.Errorf("files root must be absolute")
	}
	root, err := os.OpenRoot(rootPath)
	if err != nil {
		return nil, err
	}
	return &Service{root: root, rootPath: rootPath}, nil
}

func (s *Service) Close() error     { return s.root.Close() }
func (s *Service) RootPath() string { return s.rootPath }

func (s *Service) Locations() []Location {
	locations := []Location{{Name: "Root", Path: "/", Kind: "root"}}
	home, err := os.UserHomeDir()
	if err != nil {
		return locations
	}
	relative, err := filepath.Rel(s.rootPath, home)
	if err != nil || relative == ".." || strings.HasPrefix(relative, ".."+string(filepath.Separator)) {
		return locations
	}
	add := func(name, candidate, kind string) {
		info, statErr := s.root.Stat(candidate)
		if statErr == nil && info.IsDir() {
			locations = append(locations, Location{Name: name, Path: apiPath(candidate), Kind: kind})
		}
	}
	add("Home", filepath.ToSlash(relative), "home")
	for _, shortcut := range []struct{ name, folder, kind string }{
		{"Downloads", "Downloads", "downloads"}, {"Documents", "Documents", "documents"},
		{"Media", "Pictures", "media"},
	} {
		add(shortcut.name, path.Join(filepath.ToSlash(relative), shortcut.folder), shortcut.kind)
	}
	for _, candidate := range []struct{ name, directory, kind string }{
		{"Volumes", "Volumes", "device"}, {"Mounts", "mnt", "device"}, {"Media devices", "media", "device"},
	} {
		add(candidate.name, candidate.directory, candidate.kind)
	}
	return locations
}

func clean(requestPath string) (string, error) {
	if strings.ContainsRune(requestPath, 0) || strings.Contains(requestPath, "\\") {
		return "", ErrInvalid
	}
	requestPath = strings.TrimPrefix(requestPath, "/")
	for _, component := range strings.Split(requestPath, "/") {
		if component == ".." || strings.HasPrefix(component, copyStagingPrefix) {
			return "", ErrInvalid
		}
	}
	cleaned := path.Clean(requestPath)
	if cleaned == "." {
		return ".", nil
	}
	if path.IsAbs(cleaned) {
		return "", ErrInvalid
	}
	return cleaned, nil
}

func validName(name string) bool {
	return !strings.HasPrefix(name, copyStagingPrefix) && name != "" && name != "." && name != ".." && !strings.ContainsAny(name, "/\\\x00")
}

func apiPath(relative string) string {
	if relative == "." {
		return "/"
	}
	return "/" + relative
}

func entryFromInfo(relative string, info fs.FileInfo) Entry {
	kind := "file"
	if info.IsDir() {
		kind = "directory"
	} else if info.Mode()&os.ModeSymlink != 0 {
		kind = "symlink"
	} else if !info.Mode().IsRegular() {
		kind = "other"
	}
	return Entry{Name: info.Name(), Path: apiPath(relative), Kind: kind, Size: info.Size(), ModifiedAt: info.ModTime(), Mode: info.Mode().String(), MimeType: mime.TypeByExtension(path.Ext(info.Name()))}
}

func (s *Service) Stat(requestPath string) (Entry, error) {
	relative, err := clean(requestPath)
	if err != nil {
		return Entry{}, err
	}
	info, err := s.root.Lstat(relative)
	if err != nil {
		return Entry{}, err
	}
	entry := entryFromInfo(relative, info)
	if relative == "." {
		entry.Name = s.rootPath
	}
	return entry, nil
}

func (s *Service) List(requestPath string, offset int) (Listing, error) {
	relative, err := clean(requestPath)
	if err != nil || offset < 0 || offset > 100000 {
		return Listing{}, ErrInvalid
	}
	f, err := s.root.Open(relative)
	if err != nil {
		return Listing{}, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return Listing{}, err
	}
	if !info.IsDir() {
		return Listing{}, ErrInvalid
	}
	items, err := f.ReadDir(offset + PageSize + 1)
	if err != nil && !errors.Is(err, io.EOF) {
		return Listing{}, err
	}
	if offset > len(items) {
		return Listing{Path: apiPath(relative), Entries: []Entry{}}, nil
	}
	page := items[offset:]
	var next *int
	if len(page) > PageSize {
		page = page[:PageSize]
		value := offset + PageSize
		next = &value
	}
	entries := make([]Entry, 0, len(page))
	for _, item := range page {
		if strings.HasPrefix(item.Name(), copyStagingPrefix) {
			continue
		}
		metadata, infoErr := item.Info()
		if infoErr != nil {
			continue
		}
		entries = append(entries, entryFromInfo(path.Join(relative, item.Name()), metadata))
	}
	return Listing{Path: apiPath(relative), Entries: entries, NextOffset: next}, nil
}

func (s *Service) OpenFile(requestPath string) (*os.File, Entry, error) {
	relative, err := clean(requestPath)
	if err != nil || relative == "." {
		return nil, Entry{}, ErrInvalid
	}
	f, err := s.root.Open(relative)
	if err != nil {
		return nil, Entry{}, err
	}
	info, err := f.Stat()
	if err != nil {
		f.Close()
		return nil, Entry{}, err
	}
	if !info.Mode().IsRegular() {
		f.Close()
		return nil, Entry{}, ErrUnsupported
	}
	return f, entryFromInfo(relative, info), nil
}

func (s *Service) Mkdir(requestPath string) error {
	relative, err := clean(requestPath)
	if err != nil || relative == "." || !validName(path.Base(relative)) {
		return ErrInvalid
	}
	if _, err := s.root.Lstat(relative); err == nil {
		return ErrConflict
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return s.root.Mkdir(relative, 0o755)
}

func (s *Service) Upload(requestPath string, input io.Reader) error {
	relative, err := clean(requestPath)
	if err != nil || relative == "." || !validName(path.Base(relative)) {
		return ErrInvalid
	}
	output, err := s.root.OpenFile(relative, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
	if err != nil {
		return err
	}
	bytes, copyErr := io.Copy(output, io.LimitReader(input, (100<<20)+1))
	closeErr := output.Close()
	if copyErr != nil || closeErr != nil || bytes > 100<<20 {
		_ = s.root.Remove(relative)
		if bytes > 100<<20 {
			return ErrUnsupported
		}
		if copyErr != nil {
			return copyErr
		}
		return closeErr
	}
	return nil
}

func (s *Service) Rename(requestPath, name string) error {
	relative, err := clean(requestPath)
	if err != nil || relative == "." || !validName(name) {
		return ErrInvalid
	}
	return s.Move(apiPath(relative), apiPath(path.Join(path.Dir(relative), name)))
}

func (s *Service) Move(sourcePath, destinationPath string) error {
	s.publishMu.Lock()
	defer s.publishMu.Unlock()
	source, err := clean(sourcePath)
	if err != nil {
		return err
	}
	destination, err := clean(destinationPath)
	if err != nil || source == "." || destination == "." || source == destination || strings.HasPrefix(destination, source+"/") {
		return ErrInvalid
	}
	if _, err := s.root.Lstat(destination); err == nil {
		return ErrConflict
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return s.renameExclusive(source, destination)
}

func (s *Service) Remove(requestPath string) error {
	relative, err := clean(requestPath)
	if err != nil || relative == "." {
		return ErrInvalid
	}
	return s.root.RemoveAll(relative)
}

func (s *Service) Copy(sourcePath, destinationPath string) error {
	return s.CopyWithProgress(context.Background(), sourcePath, destinationPath, nil)
}

func (s *Service) CopyWithProgress(ctx context.Context, sourcePath, destinationPath string, progress func(int64)) error {
	source, err := clean(sourcePath)
	if err != nil {
		return err
	}
	destination, err := clean(destinationPath)
	if err != nil || source == "." || destination == "." || source == destination || strings.HasPrefix(destination, source+"/") {
		return ErrInvalid
	}
	if _, err := s.root.Lstat(destination); err == nil {
		return ErrConflict
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	count := 0
	staging := path.Join(path.Dir(destination), copyStagingPrefix+rand.Text())
	if err := s.root.Mkdir(staging, 0700); err != nil {
		return err
	}
	defer s.root.RemoveAll(staging)
	var copied int64
	report := func(bytes int64) {
		copied += bytes
		if progress != nil {
			progress(copied)
		}
	}
	if err := s.copy(ctx, source, path.Join(staging, "item"), 0, &count, report); err != nil {
		return err
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	s.publishMu.Lock()
	defer s.publishMu.Unlock()
	if _, err := s.root.Lstat(destination); err == nil {
		return ErrConflict
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return s.renameExclusive(path.Join(staging, "item"), destination)
}

func (s *Service) copy(ctx context.Context, source, destination string, depth int, count *int, progress func(int64)) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	*count++
	if depth > 32 || *count > 5000 {
		return ErrUnsupported
	}
	info, err := s.root.Lstat(source)
	if err != nil {
		return err
	}
	if info.IsDir() {
		if err := s.root.Mkdir(destination, info.Mode().Perm()); err != nil {
			return err
		}
		f, err := s.root.Open(source)
		if err != nil {
			return err
		}
		items, readErr := f.ReadDir(5001)
		f.Close()
		if readErr != nil && !errors.Is(readErr, io.EOF) {
			return readErr
		}
		if len(items) > 5000 {
			return ErrUnsupported
		}
		for _, item := range items {
			if strings.HasPrefix(item.Name(), copyStagingPrefix) {
				continue
			}
			if err := s.copy(ctx, path.Join(source, item.Name()), path.Join(destination, item.Name()), depth+1, count, progress); err != nil {
				return err
			}
		}
		return nil
	}
	if !info.Mode().IsRegular() || info.Size() > 1<<30 {
		return ErrUnsupported
	}
	input, err := s.root.Open(source)
	if err != nil {
		return err
	}
	defer input.Close()
	output, err := s.root.OpenFile(destination, os.O_WRONLY|os.O_CREATE|os.O_EXCL, info.Mode().Perm())
	if err != nil {
		return err
	}
	written, copyErr := io.Copy(copyProgressWriter{ctx, output, progress}, io.LimitReader(input, (1<<30)+1))
	if written > 1<<30 && copyErr == nil {
		copyErr = ErrUnsupported
	}
	closeErr := output.Close()
	if copyErr != nil {
		return copyErr
	}
	return closeErr
}

type copyProgressWriter struct {
	ctx      context.Context
	output   io.Writer
	progress func(int64)
}

func (w copyProgressWriter) Write(data []byte) (int, error) {
	if err := w.ctx.Err(); err != nil {
		return 0, err
	}
	n, err := w.output.Write(data)
	w.progress(int64(n))
	return n, err
}

func (s *Service) renameExclusive(source, destination string) error {
	from, err := s.root.Open(path.Dir(source))
	if err != nil {
		return err
	}
	defer from.Close()
	to, err := s.root.Open(path.Dir(destination))
	if err != nil {
		return err
	}
	defer to.Close()
	err = renameNoReplace(int(from.Fd()), path.Base(source), int(to.Fd()), path.Base(destination))
	if errors.Is(err, fs.ErrExist) {
		return ErrConflict
	}
	return err
}
