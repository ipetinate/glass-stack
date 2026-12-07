package terminal

import (
	"context"
	"os/exec"
	"strings"
	"testing"
	"time"
)

// TestTmuxBackendEndToEnd exercises the real tmux bridge on this host.
func TestTmuxBackendEndToEnd(t *testing.T) {
	if _, err := exec.LookPath("tmux"); err != nil {
		t.Skip("tmux not installed on this host")
	}

	backend := NewTmuxBackend("tmux", "", silentLogger)
	ctx := context.Background()

	probe := backend.Probe(ctx)
	if !probe.Available {
		t.Fatalf("tmux probe unavailable: %+v", probe)
	}

	session := Session{
		ID:     "t_smoketest",
		Title:  "Sessão 1",
		Shell:  "/bin/sh",
		Cols:   80,
		Rows:   24,
	}
	if err := backend.Create(ctx, session); err != nil {
		t.Fatalf("create: %v", err)
	}
	defer func() {
		_ = backend.Kill(context.Background(), session.ID)
	}()

	openCtx, cancel := context.WithCancel(ctx)
	stream, err := backend.Open(openCtx, session.ID, 120, 40)
	cancel()
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	if err := stream.SetSize(140, 50); err != nil {
		t.Fatalf("resize: %v", err)
	}

	marker := "hello-glassstack-smoke"
	if _, err := stream.Write([]byte("echo " + marker + "\r")); err != nil {
		t.Fatalf("write: %v", err)
	}

	deadline := time.Now().Add(3 * time.Second)
	captured := ""
	for time.Now().Before(deadline) {
		output, captureErr := backend.Capture(ctx, session.ID, 2000)
		if captureErr == nil && strings.Contains(string(output), marker) {
			captured = string(output)
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if captured == "" {
		t.Fatal("echo output never appeared in tmux capture")
	}

	info, infoErr := backend.PaneInfo(ctx, session.ID)
	if infoErr != nil {
		t.Fatalf("pane info: %v", infoErr)
	}
	if info.Path == "" {
		t.Fatalf("expected a pane path, got %q", info.Path)
	}
	if info.Command == "" {
		t.Fatalf("expected a pane command, got %q", info.Command)
	}

	exists, err := backend.Exists(ctx, session.ID)
	if err != nil || !exists {
		t.Fatalf("session should exist (exists=%v err=%v)", exists, err)
	}

	stream.Close()

	if err := backend.Kill(ctx, session.ID); err != nil {
		t.Fatalf("kill: %v", err)
	}
	exists, err = backend.Exists(ctx, session.ID)
	if err != nil {
		t.Fatalf("exists after kill: %v", err)
	}
	if exists {
		t.Fatal("session still exists after kill")
	}
}

// TestTmuxBackendProbeMissingBinary confirms an absent binary is reported
// as unavailable.
func TestTmuxBackendProbeMissingBinary(t *testing.T) {
	backend := NewTmuxBackend("/nonexistent/tmux", "", silentLogger)
	if probe := backend.Probe(context.Background()); probe.Available {
		t.Fatalf("expected unavailable probe, got %+v", probe)
	}
}