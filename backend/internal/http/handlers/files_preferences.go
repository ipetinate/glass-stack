package handlers

import (
	"errors"
	"net/http"

	"github.com/ipetinate/glass-stack/backend/internal/files"
)

type FilesPreferencesHandler struct{ service *files.PreferencesService }

func NewFilesPreferencesHandler(service *files.PreferencesService) *FilesPreferencesHandler {
	return &FilesPreferencesHandler{service: service}
}

func (handler *FilesPreferencesHandler) Get(
	response http.ResponseWriter,
	request *http.Request,
	userID string,
) {
	record, err := handler.service.Get(request.Context(), userID)
	if err != nil {
		writeJSON(response, http.StatusInternalServerError, map[string]string{
			"code": "file_preferences_error", "message": "Could not load File Manager preferences.",
		})
		return
	}
	writeJSON(response, http.StatusOK, record)
}

func (handler *FilesPreferencesHandler) Put(
	response http.ResponseWriter,
	request *http.Request,
	userID string,
) {
	var preferences files.Preferences
	if err := decodeJSON(request, &preferences); err != nil {
		writeJSON(response, http.StatusBadRequest, map[string]string{
			"code": "invalid_file_preferences", "message": "Invalid File Manager preferences.",
		})
		return
	}
	if err := handler.service.Save(request.Context(), userID, preferences); err != nil {
		status := http.StatusInternalServerError
		code, message := "file_preferences_error", "Could not save File Manager preferences."
		if errors.Is(err, files.ErrInvalidPreferences) {
			status, code, message = http.StatusBadRequest, "invalid_file_preferences", "Invalid File Manager preferences."
		}
		writeJSON(response, status, map[string]string{"code": code, "message": message})
		return
	}
	response.WriteHeader(http.StatusNoContent)
}
