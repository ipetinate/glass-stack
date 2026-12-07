package terminal

import (
	"context"
	"time"
)

// Store persists terminal sessions. The concrete implementation lives in
// internal/platform/database; tests provide an in-memory fake.
type Store interface {
	Create(ctx context.Context, session Session) error
	Load(ctx context.Context, id string) (Session, error)
	ListByUser(ctx context.Context, userID string) ([]Session, error)
	ListAll(ctx context.Context) ([]Session, error)
	UpdateScreen(ctx context.Context, id, screen string) error
	MarkExited(ctx context.Context, id string, code int, message, screen string) error
	UpdateMeta(ctx context.Context, session Session) error
	TouchAttached(ctx context.Context, id string, at time.Time) error
	Delete(ctx context.Context, id string) error
}