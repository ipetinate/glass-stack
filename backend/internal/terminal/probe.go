package terminal

import "context"

// Probe reports whether tmux is usable on the host.
type Probe struct {
	Available bool   `json:"available"`
	Path      string `json:"path,omitempty"`
	Version   string `json:"version,omitempty"`
}

// Backend is the tmux transport adapter. A host tmux session per terminal
// session owns the terminal grid; the adapters only move bytes and control
// the attach client processes.
type Backend interface {
	Probe(ctx context.Context) Probe
	Create(ctx context.Context, session Session) error
	Open(ctx context.Context, id string, cols, rows int) (Stream, error)
	Capture(ctx context.Context, id string, scrollback int) ([]byte, error)
	Exists(ctx context.Context, id string) (bool, error)
	Kill(ctx context.Context, id string) error
	PaneInfo(ctx context.Context, id string) (PaneInfo, error)
}