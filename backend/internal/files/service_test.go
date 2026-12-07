package files

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestServiceReadsAndChangesRealFiles(t *testing.T) {
	root := t.TempDir()
	if err := os.Mkdir(filepath.Join(root, "Documents"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "Documents", "notes.txt"), []byte("real content"), 0o644); err != nil {
		t.Fatal(err)
	}
	service, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	defer service.Close()

	listing, err := service.List("/Documents", 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(listing.Entries) != 1 || listing.Entries[0].Name != "notes.txt" || listing.Entries[0].Path != "/Documents/notes.txt" {
		t.Fatalf("unexpected listing: %+v", listing)
	}
	file, entry, err := service.OpenFile("/Documents/notes.txt")
	if err != nil {
		t.Fatal(err)
	}
	file.Close()
	if entry.MimeType != "text/plain; charset=utf-8" && entry.MimeType != "text/plain" {
		t.Fatalf("unexpected mime type: %q", entry.MimeType)
	}

	size, err := service.Size(context.Background(), "/Documents")
	if err != nil {
		t.Fatal(err)
	}
	if size.Bytes != int64(len("real content")) || size.Files != 1 || size.Partial {
		t.Fatalf("unexpected directory size: %+v", size)
	}

	if err := service.Mkdir("/Documents/New folder"); err != nil {
		t.Fatal(err)
	}
	if err := service.Copy("/Documents/notes.txt", "/Documents/New folder/notes.txt"); err != nil {
		t.Fatal(err)
	}
	if err := service.Rename("/Documents/New folder/notes.txt", "renamed.txt"); err != nil {
		t.Fatal(err)
	}
	if err := service.Move("/Documents/New folder/renamed.txt", "/Documents/moved.txt"); err != nil {
		t.Fatal(err)
	}
	if err := service.Upload("/Documents/uploaded.txt", strings.NewReader("uploaded")); err != nil {
		t.Fatal(err)
	}
	if content, err := os.ReadFile(filepath.Join(root, "Documents", "moved.txt")); err != nil || string(content) != "real content" {
		t.Fatalf("move did not preserve file: %q, %v", content, err)
	}
	if err := service.Remove("/Documents/New folder"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(root, "Documents", "New folder")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("folder still exists: %v", err)
	}
}

func TestServiceRejectsEscapesAndConflicts(t *testing.T) {
	root := t.TempDir()
	outside := t.TempDir()
	if err := os.WriteFile(filepath.Join(outside, "secret.txt"), []byte("secret"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, filepath.Join(root, "escape")); err != nil {
		t.Skipf("symlinks unavailable: %v", err)
	}
	service, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	defer service.Close()

	if _, err := service.List("/../", 0); !errors.Is(err, ErrInvalid) {
		t.Fatalf("traversal accepted: %v", err)
	}
	if _, err := service.List("/escape", 0); err == nil {
		t.Fatal("external symlink was followed")
	}
	if err := service.Remove("/"); !errors.Is(err, ErrInvalid) {
		t.Fatalf("root deletion accepted: %v", err)
	}
	if err := service.Mkdir("/folder"); err != nil {
		t.Fatal(err)
	}
	if err := service.Mkdir("/folder"); !errors.Is(err, ErrConflict) {
		t.Fatalf("duplicate folder accepted: %v", err)
	}
	if err := service.Move("/folder", "/folder/inside"); !errors.Is(err, ErrInvalid) {
		t.Fatalf("recursive move accepted: %v", err)
	}
}

func TestCopyFailureLeavesNoDestinationAndCanBeRetried(t *testing.T) {
	root := t.TempDir()
	service, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	defer service.Close()
	if err := os.Mkdir(filepath.Join(root, "source"), 0700); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(root, "source", "link")
	if err := os.Symlink("missing", link); err != nil {
		t.Fatal(err)
	}
	if err := service.Copy("/source", "/destination"); err == nil {
		t.Fatal("copy unexpectedly accepted a symlink")
	}
	if _, err := os.Stat(filepath.Join(root, "destination")); !os.IsNotExist(err) {
		t.Fatalf("destination remains after failed copy: %v", err)
	}
	if err := os.Remove(link); err != nil {
		t.Fatal(err)
	}
	if err := service.Copy("/source", "/destination"); err != nil {
		t.Fatal(err)
	}
}
