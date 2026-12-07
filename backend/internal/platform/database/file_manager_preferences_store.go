package database

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/ipetinate/glass-stack/backend/internal/files"
)

type FileManagerPreferencesStore struct{ database *Database }

func NewFileManagerPreferencesStore(database *Database) *FileManagerPreferencesStore {
	return &FileManagerPreferencesStore{database: database}
}

func (store *FileManagerPreferencesStore) GetFilePreferences(
	ctx context.Context,
	userID string,
) (files.Preferences, bool, error) {
	var encoded string
	err := store.database.db.QueryRowContext(
		ctx,
		`SELECT preferences_json FROM file_manager_preferences WHERE user_id = ?`,
		userID,
	).Scan(&encoded)
	if errors.Is(err, sql.ErrNoRows) {
		return files.Preferences{}, false, nil
	}
	if err != nil {
		return files.Preferences{}, false, err
	}
	var preferences files.Preferences
	if err := json.Unmarshal([]byte(encoded), &preferences); err != nil {
		return files.Preferences{}, false, fmt.Errorf("decode file manager preferences: %w", err)
	}
	return preferences, true, nil
}

func (store *FileManagerPreferencesStore) SaveFilePreferences(
	ctx context.Context,
	userID string,
	preferences files.Preferences,
) error {
	encoded, err := json.Marshal(preferences)
	if err != nil {
		return err
	}
	_, err = store.database.db.ExecContext(
		ctx,
		`INSERT INTO file_manager_preferences(user_id, preferences_json, updated_at)
		 VALUES(?, ?, ?)
		 ON CONFLICT(user_id) DO UPDATE SET
		 preferences_json = excluded.preferences_json,
		 updated_at = excluded.updated_at`,
		userID, string(encoded), formatTime(time.Now().UTC()),
	)
	return err
}
