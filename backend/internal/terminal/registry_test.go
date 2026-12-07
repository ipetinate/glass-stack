package terminal

import (
	"context"
	"io"
	"log/slog"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// silenceLogger avoids noise during tests.
var silentLogger = slog.New(slog.DiscardHandler)

func newTestRegistry(store Store, backend Backend, opts Options) *Registry {
	return NewRegistry(store, backend, opts, silentLogger)
}

// fakeStream implements Stream over channels the test controls.
type fakeStream struct {
	id      string
	mu      sync.Mutex
	written []byte
	sizes   []string
	closed  bool
	exitCh  chan struct{}
	once    sync.Once
}

func newFakeStream(id string) *fakeStream {
	return &fakeStream{id: id, exitCh: make(chan struct{})}
}

func (s *fakeStream) Read(p []byte) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return 0, io.EOF
	}
	return 0, io.EOF
}

func (s *fakeStream) Write(p []byte) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return 0, io.EOF
	}
	s.written = append(s.written, p...)
	return len(p), nil
}

func (s *fakeStream) SetSize(cols, rows int) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.sizes = append(s.sizes, strconv.Itoa(cols)+"x"+strconv.Itoa(rows))
	return nil
}

func (s *fakeStream) Close() error {
	s.mu.Lock()
	s.closed = true
	s.mu.Unlock()
	s.once.Do(func() { close(s.exitCh) })
	return nil
}

func (s *fakeStream) Wait() error {
	<-s.exitCh
	s.mu.Lock()
	closed := s.closed
	s.mu.Unlock()
	if closed {
		return nil
	}
	return nil
}

func (s *fakeStream) end() {
	s.Close()
}

func (s *fakeStream) writtenText() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return string(s.written)
}

// fakeBackend records state in memory, mirroring TmuxBackend's contract.
type fakeBackend struct {
	mu      sync.Mutex
	tmux    map[string]bool
	streams map[string][]*fakeStream
}

func newFakeBackend() *fakeBackend {
	return &fakeBackend{
		tmux:    map[string]bool{},
		streams: map[string][]*fakeStream{},
	}
}

func (b *fakeBackend) Probe(ctx context.Context) Probe {
	return Probe{Available: true, Path: "/bin/tmux", Version: "3.4"}
}

func (b *fakeBackend) Create(ctx context.Context, session Session) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.tmux[session.ID] = true
	return nil
}

func (b *fakeBackend) Open(ctx context.Context, id string, cols, rows int) (Stream, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if !b.tmux[id] {
		return nil, ErrNotFound
	}
	stream := newFakeStream(id)
	b.streams[id] = append(b.streams[id], stream)
	return stream, nil
}

func (b *fakeBackend) Capture(ctx context.Context, id string, scrollback int) ([]byte, error) {
	return []byte("<screen capture>"), nil
}

func (b *fakeBackend) Exists(ctx context.Context, id string) (bool, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.tmux[id], nil
}

func (b *fakeBackend) PaneInfo(ctx context.Context, id string) (PaneInfo, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if !b.tmux[id] {
		return PaneInfo{}, ErrNotFound
	}
	return PaneInfo{Command: "zsh", Path: "/home/demo/proj", Home: "/home/demo"}, nil
}

func (b *fakeBackend) Kill(ctx context.Context, id string) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	delete(b.tmux, id)
	for _, stream := range b.streams[id] {
		stream.end()
	}
	delete(b.streams, id)
	return nil
}

// sessionEnd models the tmux target terminating naturally: the session is
// gone, which makes every attached client exit.
func (b *fakeBackend) sessionEnd(id string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	delete(b.tmux, id)
	for _, stream := range b.streams[id] {
		stream.end()
	}
	delete(b.streams, id)
}

func (b *fakeBackend) stream(id string) *fakeStream {
	b.mu.Lock()
	defer b.mu.Unlock()
	streams := b.streams[id]
	if len(streams) == 0 {
		return nil
	}
	return streams[len(streams)-1]
}

// fakeStore is an in-memory Store.
type fakeStore struct {
	mu    sync.Mutex
	rows  map[string]Session
}

func newFakeStore() *fakeStore {
	return &fakeStore{rows: map[string]Session{}}
}

func (s *fakeStore) Create(ctx context.Context, session Session) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.rows[session.ID] = session
	return nil
}

func (s *fakeStore) Load(ctx context.Context, id string) (Session, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	session, ok := s.rows[id]
	if !ok {
		return Session{}, ErrNotFound
	}
	return session, nil
}

func (s *fakeStore) ListByUser(ctx context.Context, userID string) ([]Session, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var result []Session
	for _, session := range s.rows {
		if session.UserID == userID {
			result = append(result, session)
		}
	}
	return result, nil
}

func (s *fakeStore) ListAll(ctx context.Context) ([]Session, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	result := make([]Session, 0, len(s.rows))
	for _, session := range s.rows {
		result = append(result, session)
	}
	return result, nil
}

func (s *fakeStore) UpdateScreen(ctx context.Context, id, screen string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	session, ok := s.rows[id]
	if !ok {
		return ErrNotFound
	}
	session.ScreenTail = screen
	s.rows[id] = session
	return nil
}

func (s *fakeStore) MarkExited(ctx context.Context, id string, code int, message, screen string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	session, ok := s.rows[id]
	if !ok {
		return ErrNotFound
	}
	session.Status = StatusExited
	session.ExitCode = code
	session.ExitMessage = message
	session.ScreenTail = screen
	s.rows[id] = session
	return nil
}

func (s *fakeStore) TouchAttached(ctx context.Context, id string, at time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	session, ok := s.rows[id]
	if !ok {
		return ErrNotFound
	}
	session.LastAttached = at
	s.rows[id] = session
	return nil
}

func (s *fakeStore) UpdateMeta(ctx context.Context, session Session) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	existing, ok := s.rows[session.ID]
	if !ok {
		return ErrNotFound
	}
	existing.Title = session.Title
	existing.CustomIcon = session.CustomIcon
	existing.TitleLocked = session.TitleLocked
	existing.UpdatedAt = session.UpdatedAt
	s.rows[session.ID] = existing
	return nil
}

func (s *fakeStore) Delete(ctx context.Context, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ok := s.rows[id]; !ok {
		return ErrNotFound
	}
	delete(s.rows, id)
	return nil
}

func createSession(t *testing.T, registry *Registry, userID string) Session {
	t.Helper()
	session, err := registry.Create(context.Background(), userID, CreateInput{})
	if err != nil {
		t.Fatalf("create session: %v", err)
	}
	return session
}

func TestCreateAssignsSequentialTitlesPersisted(t *testing.T) {
	store := newFakeStore()
	registry := newTestRegistry(store, newFakeBackend(), Options{MaxSessionsPerUser: 4})

	first := createSession(t, registry, "u1")
	if first.Title != "Session 1" {
		t.Fatalf("first title = %q, want Session 1", first.Title)
	}
	if !strings.HasPrefix(first.ID, "t_") {
		t.Fatalf("first id = %q, want t_ prefix", first.ID)
	}
	second := createSession(t, registry, "u1")
	if second.Title != "Session 2" {
		t.Fatalf("second title = %q, want Session 2", second.Title)
	}

	reloaded, err := store.Load(context.Background(), second.ID)
	if err != nil {
		t.Fatalf("load persisted session: %v", err)
	}
	if reloaded.Title != "Session 2" || reloaded.Status != StatusRunning {
		t.Fatalf("persisted session = %+v", reloaded)
	}
}

func TestCreateRespectsPerUserLimit(t *testing.T) {
	registry := newTestRegistry(newFakeStore(), newFakeBackend(), Options{MaxSessionsPerUser: 1})

	createSession(t, registry, "u1")
	if _, err := registry.Create(context.Background(), "u1", CreateInput{}); err != ErrLimitExceeded {
		t.Fatalf("second session err = %v, want ErrLimitExceeded", err)
	}
	other := createSession(t, registry, "u2")
	if other.UserID != "u2" {
		t.Fatalf("other user session = %+v", other)
	}
}

func TestGetEnforcesOwnership(t *testing.T) {
	registry := newTestRegistry(newFakeStore(), newFakeBackend(), Options{})
	session := createSession(t, registry, "u1")

	if _, err := registry.Get(context.Background(), "u1", session.ID); err != nil {
		t.Fatalf("owner get: %v", err)
	}
	if _, err := registry.Get(context.Background(), "u2", session.ID); err != ErrNotFound {
		t.Fatalf("stranger get err = %v, want ErrNotFound", err)
	}
}

func TestUpdateRenamesSetsIconClearsAndEnforcesOwnership(t *testing.T) {
	store := newFakeStore()
	registry := newTestRegistry(store, newFakeBackend(), Options{})
	session := createSession(t, registry, "u1")

	renamed, err := registry.Update(context.Background(), "u1", session.ID, SessionUpdate{
		Title:       ptr("meu terminal"),
		TitleLocked: true,
	})
	if err != nil {
		t.Fatalf("rename: %v", err)
	}
	if renamed.Title != "meu terminal" || !renamed.TitleLocked {
		t.Fatalf("renamed session = %+v", renamed)
	}

	if _, err := registry.Update(context.Background(), "u2", session.ID, SessionUpdate{
		Title: ptr("invadido"),
	}); err != ErrNotFound {
		t.Fatalf("stranger update err = %v, want ErrNotFound", err)
	}

	withIcon, err := registry.Update(context.Background(), "u1", session.ID, SessionUpdate{
		Icon: ptr("Code2"),
	})
	if err != nil {
		t.Fatalf("set icon: %v", err)
	}
	if withIcon.CustomIcon != "Code2" || !withIcon.TitleLocked {
		t.Fatalf("icon session = %+v", withIcon)
	}

	withBackground, err := registry.Update(context.Background(), "u1", session.ID, SessionUpdate{
		Background: ptr("gray-black"),
	})
	if err != nil {
		t.Fatalf("set background: %v", err)
	}
	if withBackground.Background != "gray-black" {
		t.Fatalf("background session = %+v", withBackground)
	}

	cleared, err := registry.Update(context.Background(), "u1", session.ID, SessionUpdate{
		Clear: true,
		Title: ptr("novo"),
	})
	if err != nil {
		t.Fatalf("clear: %v", err)
	}
	if cleared.TitleLocked || cleared.CustomIcon != "" || cleared.Background != "" {
		t.Fatalf("cleared session = %+v", cleared)
	}
	if cleared.Title != "novo" {
		t.Fatalf("cleared title = %q, want novo", cleared.Title)
	}

	reloaded, err := store.Load(context.Background(), session.ID)
	if err != nil {
		t.Fatalf("reload: %v", err)
	}
	if reloaded.Title != "novo" || reloaded.TitleLocked || reloaded.CustomIcon != "" || reloaded.Background != "" {
		t.Fatalf("persisted session = %+v", reloaded)
	}
}

func TestPaneInfoPassesThroughBackend(t *testing.T) {
	registry := newTestRegistry(newFakeStore(), newFakeBackend(), Options{})
	session := createSession(t, registry, "u1")

	info, err := registry.PaneInfo(context.Background(), session.ID)
	if err != nil {
		t.Fatalf("pane info: %v", err)
	}
	if info.Command != "zsh" || info.Path != "/home/demo/proj" {
		t.Fatalf("pane info = %+v", info)
	}
}

func ptr(value string) *string {
	return &value
}

func TestWaitExitMarksExited(t *testing.T) {
	store := newFakeStore()
	backend := newFakeBackend()
	registry := newTestRegistry(store, backend, Options{})

	session := createSession(t, registry, "u1")
	attach, err := registry.Attach(context.Background(), "u1", session.ID, 0, 0)
	if err != nil {
		t.Fatalf("attach: %v", err)
	}
	if attach.PendingCapacity() <= 0 {
		t.Fatalf("pending capacity = %d", attach.PendingCapacity())
	}
	if len(attach.Replay()) == 0 {
		t.Fatal("expected replay bytes")
	}

	stream := backend.stream(session.ID)
	if stream == nil {
		t.Fatal("no live stream")
	}
	backend.sessionEnd(session.ID)

	exit := attach.WaitExit(context.Background())
	if exit.Reason != ExitReasonExited {
		t.Fatalf("exit reason = %q, want exited", exit.Reason)
	}

	reloaded, err := store.Load(context.Background(), session.ID)
	if err != nil {
		t.Fatalf("reload: %v", err)
	}
	if reloaded.Status != StatusExited {
		t.Fatalf("status = %q, want exited", reloaded.Status)
	}
	if reloaded.ScreenTail == "" {
		t.Fatal("expected screen tail persisted")
	}
}

func TestAttachTakeoverReleasesPrevious(t *testing.T) {
	registry := newTestRegistry(newFakeStore(), newFakeBackend(), Options{})

	session := createSession(t, registry, "u1")
	first, err := registry.Attach(context.Background(), "u1", session.ID, 80, 24)
	if err != nil {
		t.Fatalf("first attach: %v", err)
	}
	second, err := registry.Attach(context.Background(), "u1", session.ID, 100, 30)
	if err != nil {
		t.Fatalf("second attach: %v", err)
	}

	exit := first.WaitExit(context.Background())
	if exit.Reason != ExitReasonTakeover {
		t.Fatalf("first exit reason = %q, want takeover", exit.Reason)
	}

	if err := second.Resize(120, 40); err != nil {
		t.Fatalf("resize after takeover: %v", err)
	}
	if err := second.Write([]byte("ls\n")); err != nil {
		t.Fatalf("write after takeover: %v", err)
	}
	second.Close()

	reloaded, err := registry.Get(context.Background(), "u1", session.ID)
	if err != nil {
		t.Fatalf("session after takeover: %v", err)
	}
	if reloaded.Status != StatusRunning {
		t.Fatalf("status after takeover = %q, want running", reloaded.Status)
	}
}

func TestKillDisconnectsAndRemoves(t *testing.T) {
	store := newFakeStore()
	backend := newFakeBackend()
	registry := newTestRegistry(store, backend, Options{})

	session := createSession(t, registry, "u1")
	attach, err := registry.Attach(context.Background(), "u1", session.ID, 0, 0)
	if err != nil {
		t.Fatalf("attach: %v", err)
	}

	if err := registry.Kill(context.Background(), "u1", session.ID); err != nil {
		t.Fatalf("kill: %v", err)
	}

	exit := attach.WaitExit(context.Background())
	if exit.Reason != ExitReasonKilled {
		t.Fatalf("exit reason = %q, want killed", exit.Reason)
	}
	if _, err := store.Load(context.Background(), session.ID); err != ErrNotFound {
		t.Fatalf("reload after kill err = %v, want ErrNotFound", err)
	}
	exists, err := backend.Exists(context.Background(), session.ID)
	if err != nil || exists {
		t.Fatalf("tmux exists after kill = %v (err %v)", exists, err)
	}
}

func TestRunResurrectsAndPersists(t *testing.T) {
	store := newFakeStore()
	backend := newFakeBackend()
	registry := newTestRegistry(store, backend, Options{SweepInterval: time.Hour})

	now := time.Now().UTC()
	seeded := Session{
		ID:           "t_deadnode",
		UserID:       "u1",
		Title:        "Session 1",
		Status:       StatusRunning,
		Cols:         DefaultCols,
		Rows:         DefaultRows,
		CreatedAt:    now,
		LastAttached: now.Add(-24 * time.Hour),
		UpdatedAt:    now,
	}
	if err := store.Create(context.Background(), seeded); err != nil {
		t.Fatalf("seed: %v", err)
	}
	// tmux session for the seeded id does NOT exist on this host.

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() {
		done <- registry.Run(ctx)
	}()
	time.Sleep(50 * time.Millisecond)
	cancel()
	if err := <-done; err != nil {
		t.Fatalf("run: %v", err)
	}

	exists, err := backend.Exists(context.Background(), seeded.ID)
	if err != nil || !exists {
		t.Fatalf("tmux resurrected = %v (err %v)", exists, err)
	}
	reloaded, err := store.Load(context.Background(), seeded.ID)
	if err != nil {
		t.Fatalf("reload: %v", err)
	}
	if reloaded.ScreenTail == "" {
		t.Fatal("expected persisted screen tail after run")
	}
}