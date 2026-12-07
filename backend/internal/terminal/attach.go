package terminal

import (
	"context"
	"sync"
)

// Attach is a live attachment handed to the WebSocket pump. It proxies the
// underlying tmux client stream and remembers how to release the attachment
// back to the Registry.
type Attach struct {
	session     Session
	sessionID   string
	replay      []byte
	maxPending  int
	handle      *attachHandle
	registry    *Registry
}

func (a *Attach) Session() Session { return a.session }

// Replay is the screen snapshot captured right before streaming so the client
// can rebuild an exact screen (sent after a RESET frame).
func (a *Attach) Replay() []byte { return a.replay }

// PendingCapacity is the bounded outbound queue cap for this attachment.
func (a *Attach) PendingCapacity() int { return a.maxPending }

func (a *Attach) Read(buffer []byte) (int, error) { return a.handle.stream.Read(buffer) }

func (a *Attach) Write(buffer []byte) error {
	_, err := a.handle.stream.Write(buffer)
	return err
}

func (a *Attach) Resize(cols, rows int) error { return a.handle.stream.SetSize(cols, rows) }

// WaitExit blocks until the tmux client stops and classifies why.
func (a *Attach) WaitExit(ctx context.Context) ExitInfo {
	return a.registry.WaitExit(ctx, a)
}

// Close detaches the attachment, killing the tmux client while leaving the
// tmux session alive.
func (a *Attach) Close() { a.registry.Detach(a) }

// Outbox is a bounded queue that drops the oldest chunk when a slow client
// falls behind, so the PTY read pump never blocks behind a socket.
type Outbox struct {
	mu     sync.Mutex
	notify *sync.Cond
	buffer [][]byte
	bytes  int
	cap    int
	closed bool
}

func NewOutbox(capacity int) *Outbox {
	if capacity <= 0 {
		capacity = 512 * 1024
	}
	box := &Outbox{cap: capacity}
	box.notify = sync.NewCond(&box.mu)
	return box
}

func (box *Outbox) Put(chunk []byte) {
	if len(chunk) == 0 {
		return
	}
	box.mu.Lock()
	defer box.mu.Unlock()
	if box.closed {
		return
	}
	if len(chunk) > box.cap {
		chunk = chunk[:box.cap]
	}
	for box.bytes+len(chunk) > box.cap && len(box.buffer) > 0 {
		box.bytes -= len(box.buffer[0])
		box.buffer = box.buffer[1:]
	}
	box.buffer = append(box.buffer, chunk)
	box.bytes += len(chunk)
	box.notify.Signal()
}

func (box *Outbox) Pop() ([]byte, bool) {
	box.mu.Lock()
	defer box.mu.Unlock()
	for len(box.buffer) == 0 && !box.closed {
		box.notify.Wait()
	}
	if len(box.buffer) == 0 {
		return nil, false
	}
	chunk := box.buffer[0]
	box.buffer = box.buffer[1:]
	box.bytes -= len(chunk)
	return chunk, true
}

func (box *Outbox) Close() {
	box.mu.Lock()
	box.closed = true
	box.notify.Broadcast()
	box.mu.Unlock()
}