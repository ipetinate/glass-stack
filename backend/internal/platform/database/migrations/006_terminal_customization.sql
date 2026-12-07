ALTER TABLE terminal_sessions ADD COLUMN custom_icon TEXT NOT NULL DEFAULT '';
ALTER TABLE terminal_sessions ADD COLUMN title_locked INTEGER NOT NULL DEFAULT 0;