package terminal

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"

	"github.com/creack/pty"
)

// minimumTmuxVersion is the oldest tmux the bridge supports (capture-pane -e
// and per-client window sizing both need >= 3.2).
var minimumTmuxVersion = [2]int{3, 2}

var tmuxVersionPattern = regexp.MustCompile(`^tmux\s+(\d+)\.(\d+)`)

var (
	errTmuxVersion = fmt.Errorf("tmux %d.%d ou superior é necessário", minimumTmuxVersion[0], minimumTmuxVersion[1])
	errTmuxMissing = fmt.Errorf("tmux não encontrado no host")
	errSessionGone = fmt.Errorf("sessão tmux não existe")
	errProcessGone = fmt.Errorf("processo do cliente tmux não está em execução")
)

// TmuxBackend drives tmux through its CLI. Session grid, scrollback and
// resize are owned by tmux; this adapter only spawns and reaps the attach
// clients and reads screens back.
type TmuxBackend struct {
	binary string
	shell  string
	logger *slog.Logger
}

func NewTmuxBackend(binary, shell string, logger *slog.Logger) *TmuxBackend {
	return &TmuxBackend{
		binary: strings.TrimSpace(binary),
		shell:  strings.TrimSpace(shell),
		logger: logger,
	}
}

func (b *TmuxBackend) Probe(ctx context.Context) Probe {
	path := b.binary
	if path == "" {
		path = "tmux"
	}
	_, err := exec.LookPath(path)
	if err != nil {
		return Probe{}
	}
	output, err := b.run(ctx, "-V")
	if err != nil {
		return Probe{Available: false, Path: path}
	}
	version := strings.TrimSpace(string(output))
	if parts := tmuxVersionPattern.FindStringSubmatch(version); parts != nil {
		major, _ := strconv.Atoi(parts[1])
		minor, _ := strconv.Atoi(parts[2])
		if minimumCompatible(major, minor) {
			return Probe{Available: true, Path: path, Version: version}
		}
	}
	return Probe{Available: false, Path: path, Version: version}
}

func minimumCompatible(major, minor int) bool {
	if major != minimumTmuxVersion[0] {
		return major > minimumTmuxVersion[0]
	}
	return minor >= minimumTmuxVersion[1]
}

func (b *TmuxBackend) Create(ctx context.Context, session Session) error {
	if probe := b.Probe(ctx); !probe.Available {
		return b.unavailable(probe)
	}
	args := []string{"new-session", "-d", "-s", session.ID}
	if session.Cols >= 1 {
		args = append(args, "-x", strconv.Itoa(session.Cols))
	}
	if session.Rows >= 1 {
		args = append(args, "-y", strconv.Itoa(session.Rows))
	}
	if session.CWD != "" {
		args = append(args, "-c", session.CWD)
	}
	if b.shell != "" {
		args = append(args, b.shell)
	} else if session.Shell != "" {
		args = append(args, session.Shell)
	}
	output, err := b.run(ctx, args...)
	if b.logger != nil {
		b.logger.Debug("terminal session created", "id", session.ID, "tmux", strings.Join(args[:3], " "))
	}
	if err != nil {
		if b.logger != nil {
			b.logger.Warn("tmux new-session failed", "id", session.ID, "error", err, "output", compact(output))
		}
		return err
	}
	// tmux renders a status line by default; the glass terminal owns every
	// grid row, so the status bar is disabled on the shared server.
	if _, setErr := b.run(ctx, "set-option", "-g", "status", "off"); setErr != nil && b.logger != nil {
		b.logger.Warn("tmux status off failed", "id", session.ID, "error", setErr)
	}
	return nil
}

func (b *TmuxBackend) Open(ctx context.Context, id string, cols, rows int) (Stream, error) {
	cols, rows = clampSize(cols), clampSize(rows)
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	// The registry owns the client after Open. The attach deadline only bounds setup.
	command := exec.Command(b.binary, "attach", "-t", id)
	command.Env = sanitizedEnvironment()
	file, err := pty.StartWithSize(command, &pty.Winsize{
		Cols: uint16(cols),
		Rows: uint16(rows),
	})
	if err != nil {
		return nil, fmt.Errorf("iniciar cliente tmux: %w", err)
	}
	client := &tmuxPTY{pty: file, cmd: command}
	client.wait = sync.OnceValue(func() error {
		err := command.Wait()
		client.done.Store(true)
		_ = file.Close()
		return err
	})
	return client, nil
}

func (b *TmuxBackend) Capture(ctx context.Context, id string, scrollback int) ([]byte, error) {
	args := []string{"capture-pane", "-t", id, "-p", "-e"}
	if scrollback > 0 {
		args = append(args, "-S", "-"+strconv.Itoa(scrollback))
	}
	output, err := b.run(ctx, args...)
	if err != nil {
		if sessionMissing(output) {
			return nil, errSessionGone
		}
		return nil, fmt.Errorf("capturar tela tmux: %w", err)
	}
	return output, nil
}

func (b *TmuxBackend) Exists(ctx context.Context, id string) (bool, error) {
	output, err := b.run(ctx, "has-session", "-t", id)
	if err == nil {
		return true, nil
	}
	if sessionMissing(output) {
		return false, nil
	}
	return false, fmt.Errorf("verificar sessão tmux: %w", err)
}

func (b *TmuxBackend) Kill(ctx context.Context, id string) error {
	output, err := b.run(ctx, "kill-session", "-t", id)
	if b.logger != nil {
		b.logger.Debug("terminal session killed", "id", id, "error", err, "output", compact(output))
	}
	return err
}

// paneInfoSeparator separates tmux format placeholders in a single
// display-message invocation; neither value can legitimately contain a tab
// in a way that would split the pair ambiguously.
const paneInfoSeparator = "\t"

func (b *TmuxBackend) PaneInfo(ctx context.Context, id string) (PaneInfo, error) {
	output, err := b.run(ctx,
		"display-message",
		"-p",
		"-t", id,
		"#{pane_current_command}"+paneInfoSeparator+"#{pane_current_path}",
	)
	if err != nil {
		if sessionMissing(output) {
			return PaneInfo{}, errSessionGone
		}
		return PaneInfo{}, fmt.Errorf("ler informações do painel tmux: %w", err)
	}
	command, path, _ := strings.Cut(strings.TrimSuffix(string(output), "\n"), paneInfoSeparator)
	home, _ := os.UserHomeDir()
	return PaneInfo{
		Command: strings.TrimSpace(command),
		Path:    strings.TrimSpace(path),
		Home:    strings.TrimSpace(home),
	}, nil
}

// sessionMissing reports whether tmux output means the target session does
// not exist, including after the server has shut down entirely.
func sessionMissing(output []byte) bool {
	lower := strings.ToLower(string(output))
	return strings.Contains(lower, "no such session") ||
		strings.Contains(lower, "can't find") ||
		strings.Contains(lower, "no server running")
}

func (b *TmuxBackend) unavailable(probe Probe) error {
	if probe.Path == "" {
		return errTmuxMissing
	}
	return errTmuxVersion
}

func (b *TmuxBackend) run(ctx context.Context, args ...string) ([]byte, error) {
	command := exec.CommandContext(ctx, b.binary, args...)
	command.Env = sanitizedEnvironment()
	var buffer bytes.Buffer
	command.Stdout = &buffer
	command.Stderr = &buffer
	err := command.Run()
	if err != nil && command.ProcessState == nil {
		return buffer.Bytes(), err
	}
	return buffer.Bytes(), err
}

// compact condenses tmux output for log lines.
func compact(output []byte) string {
	value := strings.TrimSpace(string(output))
	if len(value) > 200 {
		return value[:200] + "…"
	}
	return value
}

// tmuxPTY adapts a creack/pty file to the terminal.Stream interface.
type tmuxPTY struct {
	pty  *os.File
	cmd  *exec.Cmd
	wait func() error
	done atomic.Bool
}

var _ Stream = (*tmuxPTY)(nil)

func (p *tmuxPTY) Read(buffer []byte) (int, error) {
	count, err := p.pty.Read(buffer)
	if err == io.EOF {
		return count, io.EOF
	}
	if err != nil && !p.running() {
		return count, errProcessGone
	}
	return count, err
}

func (p *tmuxPTY) Write(buffer []byte) (int, error) {
	if !p.running() {
		return 0, errProcessGone
	}
	return p.pty.Write(buffer)
}

func (p *tmuxPTY) SetSize(cols, rows int) error {
	if !p.running() {
		return errProcessGone
	}
	cols, rows = clampSize(cols), clampSize(rows)
	return pty.Setsize(p.pty, &pty.Winsize{Cols: uint16(cols), Rows: uint16(rows)})
}

func (p *tmuxPTY) Close() error {
	if p.cmd.Process != nil {
		_ = p.cmd.Process.Kill()
	}
	closeErr := p.pty.Close()
	_ = p.wait()
	return closeErr
}

func (p *tmuxPTY) Wait() error {
	return p.wait()
}

func (p *tmuxPTY) running() bool {
	return !p.done.Load()
}
