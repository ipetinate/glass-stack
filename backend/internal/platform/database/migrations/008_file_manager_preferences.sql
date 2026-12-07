CREATE TABLE IF NOT EXISTS file_manager_preferences (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    preferences_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
