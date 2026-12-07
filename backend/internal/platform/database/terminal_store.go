package database

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/ipetinate/glass-stack/backend/internal/terminal"
)

// TerminalStore is the SQLite-backed persistence for terminal sessions
// (migration 005_terminal.sql).
type TerminalStore struct {
	db *Database
}

func NewTerminalStore(db *Database) *TerminalStore {
	return &TerminalStore{db: db}
}

func (s *TerminalStore) Create(ctx context.Context, session terminal.Session) error {
	_, err := s.db.SQL().ExecContext(ctx, `
		INSERT INTO terminal_sessions (
			id, user_id, title, cwd, shell, cols, rows, status, exit_code,
			exit_message, screen_tail, custom_icon, title_locked, background,
			created_at, last_attached_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, session.ID, session.UserID, session.Title, session.CWD, session.Shell,
		session.Cols, session.Rows, string(session.Status), session.ExitCode,
		session.ExitMessage, session.ScreenTail, session.CustomIcon,
		titleLockedInt(session.TitleLocked), session.Background,
		session.CreatedAt.Format(time.RFC3339Nano),
		session.LastAttached.Format(time.RFC3339Nano),
		session.UpdatedAt.Format(time.RFC3339Nano))
	if err != nil {
		return fmt.Errorf("create terminal session: %w", err)
	}
	return nil
}

func (s *TerminalStore) Load(ctx context.Context, id string) (terminal.Session, error) {
	row := s.db.SQL().QueryRowContext(ctx, `
		SELECT id, user_id, title, cwd, shell, cols, rows, status, exit_code,
			exit_message, screen_tail, custom_icon, title_locked, background,
			created_at, last_attached_at, updated_at
		FROM terminal_sessions
		WHERE id = ?
	`, id)
	session, err := scanSession(row)
	if errors.Is(err, sql.ErrNoRows) {
		return terminal.Session{}, terminal.ErrNotFound
	}
	if err != nil {
		return terminal.Session{}, fmt.Errorf("load terminal session: %w", err)
	}
	return session, nil
}

func (s *TerminalStore) ListByUser(ctx context.Context, userID string) ([]terminal.Session, error) {
	rows, err := s.db.SQL().QueryContext(ctx, `
		SELECT id, user_id, title, cwd, shell, cols, rows, status, exit_code,
			exit_message, screen_tail, custom_icon, title_locked, background,
			created_at, last_attached_at, updated_at
		FROM terminal_sessions
		WHERE user_id = ?
		ORDER BY created_at
	`, userID)
	if err != nil {
		return nil, fmt.Errorf("list terminal sessions: %w", err)
	}
	defer rows.Close()
	return scanSessions(rows)
}

func (s *TerminalStore) ListAll(ctx context.Context) ([]terminal.Session, error) {
	rows, err := s.db.SQL().QueryContext(ctx, `
		SELECT id, user_id, title, cwd, shell, cols, rows, status, exit_code,
			exit_message, screen_tail, custom_icon, title_locked, background,
			created_at, last_attached_at, updated_at
		FROM terminal_sessions
		ORDER BY created_at
	`)
	if err != nil {
		return nil, fmt.Errorf("list all terminal sessions: %w", err)
	}
	defer rows.Close()
	return scanSessions(rows)
}

func (s *TerminalStore) UpdateScreen(ctx context.Context, id, screen string) error {
	_, err := s.db.SQL().ExecContext(ctx, `
		UPDATE terminal_sessions SET screen_tail = ?, updated_at = ?
		WHERE id = ?
	`, screen, time.Now().UTC().Format(time.RFC3339Nano), id)
	if err != nil {
		return fmt.Errorf("update terminal screen: %w", err)
	}
	return nil
}

func (s *TerminalStore) MarkExited(ctx context.Context, id string, code int, message, screen string) error {
	_, err := s.db.SQL().ExecContext(ctx, `
		UPDATE terminal_sessions SET
			status = 'exited', exit_code = ?, exit_message = ?, screen_tail = ?,
			updated_at = ?
		WHERE id = ?
	`, code, message, screen, time.Now().UTC().Format(time.RFC3339Nano), id)
	if err != nil {
		return fmt.Errorf("mark terminal session exited: %w", err)
	}
	return nil
}

func (s *TerminalStore) TouchAttached(ctx context.Context, id string, at time.Time) error {
	_, err := s.db.SQL().ExecContext(ctx, `
		UPDATE terminal_sessions SET last_attached_at = ?, updated_at = ?
		WHERE id = ?
	`, at.Format(time.RFC3339Nano), at.Format(time.RFC3339Nano), id)
	if err != nil {
		return fmt.Errorf("touch terminal session: %w", err)
	}
	return nil
}

// UpdateMeta persists the editable metadata of an existing session: title,
// custom icon and the title lock flag.
func (s *TerminalStore) UpdateMeta(ctx context.Context, session terminal.Session) error {
	result, err := s.db.SQL().ExecContext(ctx, `
		UPDATE terminal_sessions SET
			title = ?, custom_icon = ?, title_locked = ?, background = ?,
			updated_at = ?
		WHERE id = ?
	`, session.Title, session.CustomIcon,
		titleLockedInt(session.TitleLocked), session.Background,
		session.UpdatedAt.Format(time.RFC3339Nano), session.ID)
	if err != nil {
		return fmt.Errorf("update terminal session meta: %w", err)
	}
	affected, _ := result.RowsAffected()
	if affected == 0 {
		return terminal.ErrNotFound
	}
	return nil
}

func titleLockedInt(locked bool) int {
	if locked {
		return 1
	}
	return 0
}

func (s *TerminalStore) Delete(ctx context.Context, id string) error {
	result, err := s.db.SQL().ExecContext(ctx, `
		DELETE FROM terminal_sessions WHERE id = ?
	`, id)
	if err != nil {
		return fmt.Errorf("delete terminal session: %w", err)
	}
	affected, _ := result.RowsAffected()
	if affected == 0 {
		return terminal.ErrNotFound
	}
	return nil
}

type sqlRow interface {
	Scan(dest ...any) error
}

func scanSession(row sqlRow) (terminal.Session, error) {
	var (
		session      terminal.Session
		status       string
		titleLocked  int
		createdAt    string
		lastAttached string
		updatedAt    string
	)
	if err := row.Scan(
		&session.ID, &session.UserID, &session.Title, &session.CWD,
		&session.Shell, &session.Cols, &session.Rows, &status, &session.ExitCode,
		&session.ExitMessage, &session.ScreenTail, &session.CustomIcon,
		&titleLocked, &session.Background, &createdAt, &lastAttached, &updatedAt,
	); err != nil {
		return session, err
	}
	session.Status = terminal.Status(status)
	session.TitleLocked = titleLocked != 0
	if parsed, parseErr := time.Parse(time.RFC3339Nano, createdAt); parseErr == nil {
		session.CreatedAt = parsed
	}
	if parsed, parseErr := time.Parse(time.RFC3339Nano, lastAttached); parseErr == nil {
		session.LastAttached = parsed
	}
	if parsed, parseErr := time.Parse(time.RFC3339Nano, updatedAt); parseErr == nil {
		session.UpdatedAt = parsed
	}
	return session, nil
}

func scanSessions(rows *sql.Rows) ([]terminal.Session, error) {
	sessions := make([]terminal.Session, 0)
	for rows.Next() {
		session, err := scanSession(rows)
		if err != nil {
			return nil, fmt.Errorf("scan terminal session: %w", err)
		}
		sessions = append(sessions, session)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate terminal sessions: %w", err)
	}
	return sessions, nil
}