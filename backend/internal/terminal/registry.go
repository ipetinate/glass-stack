package terminal

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"os/exec"
	"strings"
	"sync"
	"time"
)

// Options tunes Registry behaviour. Fields mirror GLASS_TERMINAL_* config.
type Options struct {
	MaxSessionsPerUser int
	OrphanTTL          time.Duration
	ScrollbackLines    int
	MaxPendingBytes    int
	SweepInterval      time.Duration
	Shell              string
}

// ExitInfo classifies how an attachment ended, sent as an OpExit frame.
type ExitInfo struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
	Reason  string `json:"reason"`
}

// Registry owns every terminal session: limits, takeovers, the orphan
// sweeper and daemon-restart resurrection. It is single-writer-safe; the HTTP
// pump only touches handles handed out by Attach.
type Registry struct {
	store    Store
	backend  Backend
	opts     Options
	logger   *slog.Logger
	mu       sync.Mutex
	sessions map[string]*sessionRuntime
	gen      uint64
}

type sessionRuntime struct {
	session Session
	handle  *attachHandle
}

// attachHandle is the live stream for one WebSocket attachment.
type attachHandle struct {
	id     uint64
	stream Stream
	reason string
}

func NewRegistry(store Store, backend Backend, opts Options, logger *slog.Logger) *Registry {
	if opts.MaxSessionsPerUser <= 0 {
		opts.MaxSessionsPerUser = 8
	}
	if opts.OrphanTTL <= 0 {
		opts.OrphanTTL = 7 * 24 * time.Hour
	}
	if opts.ScrollbackLines <= 0 {
		opts.ScrollbackLines = 2000
	}
	if opts.MaxPendingBytes <= 0 {
		opts.MaxPendingBytes = 512 * 1024
	}
	if opts.SweepInterval <= 0 {
		opts.SweepInterval = 5 * time.Minute
	}
	return &Registry{
		store:    store,
		backend:  backend,
		opts:     opts,
		logger:   logger,
		sessions: map[string]*sessionRuntime{},
	}
}

func (r *Registry) Capabilities(ctx context.Context) Probe {
	return r.backend.Probe(ctx)
}

func (r *Registry) Create(ctx context.Context, userID string, input CreateInput) (Session, error) {
	existing, err := r.store.ListByUser(ctx, userID)
	if err != nil {
		return Session{}, fmtErr("listar sessões", err)
	}
	running := 0
	for _, session := range existing {
		if session.Status == StatusRunning {
			running++
		}
	}
	if running >= r.opts.MaxSessionsPerUser {
		return Session{}, ErrLimitExceeded
	}
	id, err := newSessionID()
	if err != nil {
		return Session{}, fmtErr("gerar id da sessão", err)
	}
	cwd, err := resolveCWD(input.CWD)
	if err != nil {
		return Session{}, fmtErr("resolver diretório", err)
	}
	shell := resolveShell(r.opts.Shell, input.Shell)
	title := strings.TrimSpace(input.Title)
	if title == "" {
		title = fmt.Sprintf("Session %d", len(existing)+1)
	}
	cols, rows := input.Cols, input.Rows
	if cols < 1 {
		cols = DefaultCols
	}
	if rows < 1 {
		rows = DefaultRows
	}
	now := time.Now().UTC()
	session := Session{
		ID:           id,
		UserID:       userID,
		Title:        title,
		CWD:          cwd,
		Shell:        shell,
		Cols:         cols,
		Rows:         rows,
		Status:       StatusRunning,
		ExitCode:     -1,
		CreatedAt:    now,
		LastAttached: now,
		UpdatedAt:    now,
	}
	if err := r.backend.Create(ctx, session); err != nil {
		if errors.Is(err, errTmuxMissing) || errors.Is(err, errTmuxVersion) {
			return Session{}, ErrUnavailable
		}
		return Session{}, err
	}
	if err := r.store.Create(ctx, session); err != nil {
		return Session{}, fmtErr("persistir sessão", err)
	}
	r.mu.Lock()
	r.sessions[id] = &sessionRuntime{session: session}
	r.mu.Unlock()
	return session, nil
}

func (r *Registry) Get(ctx context.Context, userID, id string) (Session, error) {
	session, err := r.store.Load(ctx, id)
	if err != nil {
		return Session{}, err
	}
	if session.UserID != userID {
		return Session{}, ErrNotFound
	}
	return session, nil
}

func (r *Registry) List(ctx context.Context, userID string) ([]Session, error) {
	return r.store.ListByUser(ctx, userID)
}

// Update applies a client edit (rename, custom icon or customization reset)
// to a durable session. Sessions are only editable by their owner.
func (r *Registry) Update(ctx context.Context, userID, id string, update SessionUpdate) (Session, error) {
	session, err := r.store.Load(ctx, id)
	if err != nil {
		return Session{}, err
	}
	if session.UserID != userID {
		return Session{}, ErrNotFound
	}
	if update.Clear {
		session.TitleLocked = false
		session.CustomIcon = ""
		session.Background = ""
		if update.Title != nil {
			session.Title = strings.TrimSpace(*update.Title)
		}
	} else {
		if update.Title != nil {
			session.Title = strings.TrimSpace(*update.Title)
			if update.TitleLocked {
				session.TitleLocked = true
			}
		}
		if update.Icon != nil {
			session.CustomIcon = strings.TrimSpace(*update.Icon)
		}
		if update.Background != nil {
			session.Background = strings.TrimSpace(*update.Background)
		}
	}
	session.UpdatedAt = time.Now().UTC()
	if err := r.store.UpdateMeta(ctx, session); err != nil {
		return Session{}, fmtErr("persistir sessão", err)
	}
	r.mu.Lock()
	if rt := r.sessions[id]; rt != nil {
		rt.session.Title = session.Title
		rt.session.CustomIcon = session.CustomIcon
		rt.session.TitleLocked = session.TitleLocked
		rt.session.Background = session.Background
		rt.session.UpdatedAt = session.UpdatedAt
	}
	r.mu.Unlock()
	return session, nil
}

// PaneInfo snapshots the tmux pane for live title derivation.
func (r *Registry) PaneInfo(ctx context.Context, id string) (PaneInfo, error) {
	return r.backend.PaneInfo(ctx, id)
}

// Kill terminates a session: live client is disconnected, the tmux target is
// killed and the row is removed. Sessions are only killable by their owner.
func (r *Registry) Kill(ctx context.Context, userID, id string) error {
	session, err := r.store.Load(ctx, id)
	if err != nil {
		return err
	}
	if session.UserID != userID {
		return ErrNotFound
	}
	handle := r.takeHandle(id, ExitReasonKilled)
	if handle != nil {
		_ = handle.stream.Close()
	}
	_ = r.backend.Kill(ctx, id)
	if err := r.store.Delete(ctx, id); err != nil && !errors.Is(err, ErrNotFound) {
		return err
	}
	r.mu.Lock()
	delete(r.sessions, id)
	r.mu.Unlock()
	return nil
}

// Attach opens a live stream to an existing session, captures the current
// screen for replay and performs takeover of any previous attachment.
func (r *Registry) Attach(ctx context.Context, userID, id string, cols, rows int) (*Attach, error) {
	start := time.Now()
	step := func(name string) {
		if r.logger != nil {
			r.logger.Info("attach step", "id", id, "step", name, "elapsed", time.Since(start).String())
		}
	}
	step("start")
	session, err := r.store.Load(ctx, id)
	step("load")
	if err != nil {
		return nil, err
	}
	if session.UserID != userID {
		return nil, ErrNotFound
	}
	if session.Status != StatusRunning {
		return nil, ErrSessionEnded
	}
	if cols < 1 {
		cols = session.Cols
	}
	if rows < 1 {
		rows = session.Rows
	}
	stream, err := r.backend.Open(ctx, id, cols, rows)
	step("open")
	if err != nil {
		return nil, err
	}
	replay, err := r.backend.Capture(ctx, id, r.opts.ScrollbackLines)
	step("capture")
	if err != nil {
		_ = stream.Close()
		return nil, fmtErr("preparar replay", err)
	}

	r.mu.Lock()
	rt := r.sessions[id]
	if rt == nil {
		rt = &sessionRuntime{session: session}
		r.sessions[id] = rt
	}
	prev := rt.handle
	handle := &attachHandle{id: r.gen + 1, stream: stream}
	r.gen++
	rt.handle = handle
	if prev != nil {
		prev.reason = ExitReasonTakeover
	}
	r.mu.Unlock()

	// Takeover: the previous attachment must be detached before this one
	// becomes live, keeping PTY input unambiguous.
	if prev != nil {
		_ = prev.stream.Close()
	}

	if err := r.store.TouchAttached(ctx, id, time.Now().UTC()); err != nil && r.logger != nil {
		r.logger.Debug("touch attach failed", "id", id, "error", err)
	}
	return &Attach{
		session:    session,
		sessionID:  id,
		replay:     replay,
		maxPending: r.opts.MaxPendingBytes,
		handle:     handle,
		registry:   r,
	}, nil
}

// WaitExit blocks until the attachment's tmux client stops, then classifies
// why and updates durable session state when the session actually ended.
func (r *Registry) WaitExit(ctx context.Context, a *Attach) ExitInfo {
	waitErr := a.handle.stream.Wait()

	r.mu.Lock()
	reason := a.handle.reason
	screenTail := ""
	if rt := r.sessions[a.sessionID]; rt != nil {
		screenTail = rt.session.ScreenTail
	}
	r.mu.Unlock()

	if reason == "" {
		exists, existsErr := r.backend.Exists(ctx, a.sessionID)
		if existsErr == nil && exists {
			reason = ExitReasonDetached
		} else {
			reason = ExitReasonExited
		}
	}

	code := exitCode(waitErr)
	switch reason {
	case ExitReasonKilled:
		return ExitInfo{Code: -1, Message: "Session ended", Reason: reason}
	case ExitReasonTakeover:
		return ExitInfo{Code: code, Message: "Connected in another window", Reason: reason}
	case ExitReasonDetached:
		return ExitInfo{Code: code, Message: "Session disconnected", Reason: reason}
	default:
		message := "Session ended"
		if code != 0 {
			message = fmt.Sprintf("Session ended (code %d)", code)
		}
		tail := screenTail
		if captured, captureErr := r.backend.Capture(context.Background(), a.sessionID, r.opts.ScrollbackLines); captureErr == nil {
			tail = string(captured)
		}
		if err := r.store.MarkExited(ctx, a.sessionID, code, message, tail); err != nil && r.logger != nil {
			r.logger.Warn("mark session exited failed", "id", a.sessionID, "error", err)
		}
		r.mu.Lock()
		if current := r.sessions[a.sessionID]; current != nil {
			current.session.Status = StatusExited
			current.session.ExitCode = code
			current.session.ExitMessage = message
			current.session.ScreenTail = tail
			current.session.UpdatedAt = time.Now().UTC()
		}
		r.mu.Unlock()
		return ExitInfo{Code: code, Message: message, Reason: reason}
	}
}

// Detach releases an attachment after the client socket closed.
func (r *Registry) Detach(a *Attach) {
	_ = a.handle.stream.Close()
	r.mu.Lock()
	if rt := r.sessions[a.sessionID]; rt != nil && rt.handle == a.handle {
		rt.handle = nil
	}
	a.handle.reason = ExitReasonDetached
	r.mu.Unlock()
	_ = r.store.TouchAttached(context.Background(), a.sessionID, time.Now().UTC())
}

// Run starts resurrection, then services the orphan sweeper until ctx is
// cancelled and persists screen tails for the daemon-restart path.
func (r *Registry) Run(ctx context.Context) error {
	if err := r.resurrect(ctx); err != nil && r.logger != nil {
		r.logger.Warn("terminal resurrect failed", "error", err)
	}
	sweepCtx, cancel := context.WithCancel(ctx)
	go r.sweepLoop(sweepCtx)
	<-ctx.Done()
	cancel()
	if err := r.persistScreens(context.Background()); err != nil && r.logger != nil {
		r.logger.Warn("terminal persist screens failed", "error", err)
	}
	return nil
}

func (r *Registry) resurrect(ctx context.Context) error {
	sessions, err := r.store.ListAll(ctx)
	if err != nil {
		return fmtErr("carregar sessões para resurrect", err)
	}
	count := 0
	for _, session := range sessions {
		if session.Status != StatusRunning {
			continue
		}
		exists, existsErr := r.backend.Exists(ctx, session.ID)
		if existsErr != nil || !exists {
			if createErr := r.backend.Create(ctx, session); createErr != nil {
				if r.logger != nil {
					r.logger.Warn("resurrect failed", "id", session.ID, "error", createErr)
				}
				continue
			}
		}
		r.mu.Lock()
		r.sessions[session.ID] = &sessionRuntime{session: session}
		r.mu.Unlock()
		count++
	}
	if r.logger != nil {
		r.logger.Info("terminal resurrect completed", "sessions", count)
	}
	return nil
}

func (r *Registry) sweepLoop(ctx context.Context) {
	ticker := time.NewTicker(r.opts.SweepInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			r.sweep(context.Background())
		}
	}
}

func (r *Registry) sweep(ctx context.Context) {
	sessions, err := r.store.ListAll(ctx)
	if err != nil {
		if r.logger != nil {
			r.logger.Warn("terminal sweep list failed", "error", err)
		}
		return
	}
	cutoff := time.Now().UTC().Add(-r.opts.OrphanTTL)
	for _, session := range sessions {
		r.mu.Lock()
		rt := r.sessions[session.ID]
		live := rt != nil && rt.handle != nil
		r.mu.Unlock()
		if live {
			continue
		}
		if session.Status != StatusExited && session.LastAttached.After(cutoff) {
			continue
		}
		r.killPersisted(ctx, session.ID)
	}
}

func (r *Registry) killPersisted(ctx context.Context, id string) {
	handle := r.takeHandle(id, ExitReasonKilled)
	if handle != nil {
		_ = handle.stream.Close()
	}
	_ = r.backend.Kill(ctx, id)
	if err := r.store.Delete(ctx, id); err != nil && r.logger != nil && !errors.Is(err, ErrNotFound) {
		r.logger.Warn("terminal sweep delete failed", "id", id, "error", err)
	}
	r.mu.Lock()
	delete(r.sessions, id)
	r.mu.Unlock()
	if r.logger != nil {
		r.logger.Info("terminal session swept (orphan)", "id", id)
	}
}

func (r *Registry) persistScreens(ctx context.Context) error {
	r.mu.Lock()
	ids := make([]string, 0, len(r.sessions))
	for id, rt := range r.sessions {
		if rt.session.Status == StatusRunning {
			ids = append(ids, id)
		}
	}
	r.mu.Unlock()
	for _, id := range ids {
		captured, err := r.backend.Capture(ctx, id, r.opts.ScrollbackLines)
		if err != nil {
			continue
		}
		if err := r.store.UpdateScreen(ctx, id, string(captured)); err != nil && r.logger != nil {
			r.logger.Debug("persist screen failed", "id", id, "error", err)
		}
	}
	return nil
}

// takeHandle detaches the live handle of a session (marking its reason)
// without touching tmux or the store. It is used by kill and sweep paths.
func (r *Registry) takeHandle(id, reason string) *attachHandle {
	r.mu.Lock()
	defer r.mu.Unlock()
	rt := r.sessions[id]
	if rt == nil || rt.handle == nil {
		return nil
	}
	handle := rt.handle
	handle.reason = reason
	rt.handle = nil
	return handle
}

func newSessionID() (string, error) {
	buffer := make([]byte, 8)
	if _, err := rand.Read(buffer); err != nil {
		return "", err
	}
	return "t_" + hex.EncodeToString(buffer), nil
}

func exitCode(err error) int {
	if err == nil {
		return 0
	}
	if exit, ok := err.(*exec.ExitError); ok {
		return exit.ExitCode()
	}
	return 1
}
