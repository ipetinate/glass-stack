CREATE TABLE IF NOT EXISTS terminal_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT '',
    cwd TEXT NOT NULL DEFAULT '',
    shell TEXT NOT NULL DEFAULT '',
    cols INTEGER NOT NULL DEFAULT 80,
    rows INTEGER NOT NULL DEFAULT 24,
    status TEXT NOT NULL CHECK (status IN ('running', 'exited')),
    exit_code INTEGER NOT NULL DEFAULT -1,
    exit_message TEXT NOT NULL DEFAULT '',
    screen_tail TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    last_attached_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX terminal_sessions_user_id_idx ON terminal_sessions(user_id);
CREATE INDEX terminal_sessions_created_at_idx ON terminal_sessions(created_at);