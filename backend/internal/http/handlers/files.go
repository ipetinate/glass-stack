package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"mime"
	"net/http"
	"os"
	"path"
	"strconv"
	"time"

	"github.com/ipetinate/glass-stack/backend/internal/files"
)

type FilesHandler struct{ service *files.Service }

func NewFilesHandler(service *files.Service) *FilesHandler { return &FilesHandler{service: service} }

func (h *FilesHandler) Locations(response http.ResponseWriter, request *http.Request) {
	writeJSON(response, http.StatusOK, map[string]any{"locations": h.service.Locations()})
}

func fileError(response http.ResponseWriter, err error) {
	status, code, message := http.StatusInternalServerError, "file_error", "The file operation failed."
	switch {
	case errors.Is(err, files.ErrInvalid):
		status, code, message = http.StatusBadRequest, "invalid_path", "Invalid file path or name."
	case errors.Is(err, files.ErrConflict), errors.Is(err, os.ErrExist):
		status, code, message = http.StatusConflict, "file_exists", "A file with that name already exists."
	case errors.Is(err, os.ErrNotExist):
		status, code, message = http.StatusNotFound, "file_missing", "The file or folder no longer exists."
	case errors.Is(err, os.ErrPermission):
		status, code, message = http.StatusForbidden, "file_denied", "The server process cannot access this path."
	case errors.Is(err, files.ErrUnsupported):
		status, code, message = http.StatusUnprocessableEntity, "unsupported_file", "This file type or size is not supported for this operation."
	}
	writeJSON(response, status, map[string]string{"code": code, "message": message})
}

func (h *FilesHandler) List(response http.ResponseWriter, request *http.Request) {
	offset := 0
	if raw := request.URL.Query().Get("offset"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil {
			fileError(response, files.ErrInvalid)
			return
		}
		offset = parsed
	}
	listing, err := h.service.List(request.URL.Query().Get("path"), offset)
	if err != nil {
		fileError(response, err)
		return
	}
	writeJSON(response, http.StatusOK, listing)
}

func (h *FilesHandler) Metadata(response http.ResponseWriter, request *http.Request) {
	entry, err := h.service.Stat(request.URL.Query().Get("path"))
	if err != nil {
		fileError(response, err)
		return
	}
	writeJSON(response, http.StatusOK, entry)
}

func (h *FilesHandler) Size(response http.ResponseWriter, request *http.Request) {
	ctx, cancel := context.WithTimeout(request.Context(), 5*time.Second)
	defer cancel()
	result, err := h.service.Size(ctx, request.URL.Query().Get("path"))
	if err != nil {
		fileError(response, err)
		return
	}
	writeJSON(response, http.StatusOK, result)
}

func (h *FilesHandler) Content(response http.ResponseWriter, request *http.Request) {
	file, entry, err := h.service.OpenFile(request.URL.Query().Get("path"))
	if err != nil {
		fileError(response, err)
		return
	}
	defer file.Close()
	mediaType := mime.TypeByExtension(path.Ext(entry.Name))
	if mediaType == "" {
		mediaType = "application/octet-stream"
	}
	response.Header().Set("Content-Type", mediaType)
	response.Header().Set("X-Content-Type-Options", "nosniff")
	if request.URL.Query().Get("download") == "1" {
		response.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": entry.Name}))
	} else {
		response.Header().Set("Content-Security-Policy", "sandbox")
	}
	http.ServeContent(response, request, entry.Name, entry.ModifiedAt, file)
}

func (h *FilesHandler) CreateFolder(response http.ResponseWriter, request *http.Request) {
	var payload struct {
		Path string `json:"path"`
	}
	if err := decodeJSON(request, &payload); err != nil {
		fileError(response, files.ErrInvalid)
		return
	}
	if err := h.service.Mkdir(payload.Path); err != nil {
		fileError(response, err)
		return
	}
	response.WriteHeader(http.StatusCreated)
}

func (h *FilesHandler) Upload(response http.ResponseWriter, request *http.Request) {
	if request.ContentLength > 100<<20 {
		fileError(response, files.ErrUnsupported)
		return
	}
	if err := h.service.Upload(request.URL.Query().Get("path"), request.Body); err != nil {
		fileError(response, err)
		return
	}
	response.WriteHeader(http.StatusCreated)
}

func (h *FilesHandler) Rename(response http.ResponseWriter, request *http.Request) {
	var payload struct {
		Path string `json:"path"`
		Name string `json:"name"`
	}
	if err := decodeJSON(request, &payload); err != nil {
		fileError(response, files.ErrInvalid)
		return
	}
	if err := h.service.Rename(payload.Path, payload.Name); err != nil {
		fileError(response, err)
		return
	}
	response.WriteHeader(http.StatusNoContent)
}

func (h *FilesHandler) Transfer(response http.ResponseWriter, request *http.Request) {
	var payload struct {
		Source      string `json:"source"`
		Destination string `json:"destination"`
		Mode        string `json:"mode"`
	}
	if err := decodeJSON(request, &payload); err != nil {
		fileError(response, files.ErrInvalid)
		return
	}
	var err error
	switch payload.Mode {
	case "copy":
		if request.Header.Get("Accept") == "application/x-ndjson" {
			response.Header().Set("Content-Type", "application/x-ndjson")
			encoder := json.NewEncoder(response)
			controller := http.NewResponseController(response)
			total := int64(0)
			if entry, statErr := h.service.Stat(payload.Source); statErr == nil {
				switch entry.Kind {
				case "file":
					total = entry.Size
				case "directory":
					sizeCtx, cancel := context.WithTimeout(request.Context(), time.Second)
					size, sizeErr := h.service.Size(sizeCtx, payload.Source)
					cancel()
					if sizeErr == nil && !size.Partial {
						total = size.Bytes
					}
				}
			}
			_ = encoder.Encode(map[string]any{"bytes": 0, "total": total})
			_ = controller.Flush()
			last := time.Time{}
			err := h.service.CopyWithProgress(request.Context(), payload.Source, payload.Destination, func(bytes int64) {
				if time.Since(last) < 150*time.Millisecond {
					return
				}
				last = time.Now()
				if encoder.Encode(map[string]any{"bytes": bytes, "total": total}) == nil {
					_ = controller.Flush()
				}
			})
			result := map[string]any{"done": true}
			if errors.Is(err, files.ErrConflict) {
				result["error"] = "A file or folder with this name already exists."
			} else if err != nil {
				result["error"] = "The copy failed. You can try again."
			}
			_ = encoder.Encode(result)
			return
		}
		err = h.service.CopyWithProgress(request.Context(), payload.Source, payload.Destination, nil)
	case "move":
		err = h.service.Move(payload.Source, payload.Destination)
	default:
		err = files.ErrInvalid
	}
	if err != nil {
		fileError(response, err)
		return
	}
	response.WriteHeader(http.StatusNoContent)
}

func (h *FilesHandler) Delete(response http.ResponseWriter, request *http.Request) {
	if err := h.service.Remove(request.URL.Query().Get("path")); err != nil {
		fileError(response, err)
		return
	}
	response.WriteHeader(http.StatusNoContent)
}
