package terminal

import (
	"errors"
	"io"
	"time"
)

// Status mirrors the terminal_sessions.status vocabulary.
type Status string

const (
	StatusRunning Status = "running"
	StatusExited  Status = "exited"
)

// Exit reasons communicated to attached clients.
const (
	ExitReasonExited   = "exited"
	ExitReasonTakeover = "takeover"
	ExitReasonDetached = "detached"
	ExitReasonKilled   = "killed"
)

const (
	DefaultCols = 80
	DefaultRows = 24
)

var (
	ErrNotFound       = errors.New("sessão não encontrada")
	ErrLimitExceeded  = errors.New("limite de sessões atingido")
	ErrUnavailable    = errors.New("terminal indisponível no host")
	ErrSessionEnded   = errors.New("sessão já encerrada")
	ErrNotOwned       = errors.New("sessão não pertence ao usuário")
)

// Session is the durable state of one terminal session.
type Session struct {
	ID           string
	UserID       string
	Title        string
	CWD          string
	Shell        string
	Cols         int
	Rows         int
	Status       Status
	ExitCode     int
	ExitMessage  string
	ScreenTail   string
	CustomIcon   string
	TitleLocked  bool
	Background   string
	CreatedAt    time.Time
	LastAttached time.Time
	UpdatedAt    time.Time
}

// CreateInput carries the client-controlled options for a new session.
type CreateInput struct {
	Title string
	CWD   string
	Shell string
	Cols  int
	Rows  int
}

// SessionUpdate carries the client-controlled edits for an existing session.
// Clear resets customization (custom icon removed, title lock released,
// background reset) and wins over any individual fields.
type SessionUpdate struct {
	Title       *string
	Icon        *string
	Background  *string
	TitleLocked bool
	Clear       bool
}

// PaneInfo is a lightweight snapshot of a tmux pane used to derive live tab
// titles: the running/foreground command and the current working directory.
// Home is the pane user's home so clients can render paths as ~/relative.
type PaneInfo struct {
	Command string `json:"command"`
	Path    string `json:"path"`
	Home    string `json:"home,omitempty"`
}

// Stream is the interactive byte pipe attached to a tmux attach client.
type Stream interface {
	io.ReadWriteCloser
	SetSize(cols, rows int) error
	Wait() error
}