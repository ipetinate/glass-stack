package terminal

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// denyEnvironment hints that, if present in a variable name, it must be
// stripped so secrets never reach a terminal session.
var denyEnvironmentHints = []string{
	"token", "secret", "password", "passwd", "key", "credential",
	"apikey", "api_key", "client_secret", "access_key", "authorization",
}

// sanitizedEnvironment returns the process environment with sensitive
// variables and shell-breaking overrides removed, ready to pass to tmux.
func sanitizedEnvironment() []string {
	filtered := make([]string, 0, len(os.Environ()))
	for _, entry := range os.Environ() {
		name, _, _ := strings.Cut(entry, "=")
		lower := strings.ToLower(name)
		if strings.HasPrefix(lower, "glass_") {
			continue
		}
		if name == "COLUMNS" || name == "LINES" || name == "TERM" {
			continue
		}
		if matchesDenyHint(lower) {
			continue
		}
		filtered = append(filtered, entry)
	}
	filtered = append(filtered, "TERM=xterm-256color")
	if !hasEnvironmentVariable(filtered, "LANG") {
		filtered = append(filtered, "LANG=C.UTF-8")
	}
	return filtered
}

func matchesDenyHint(lowerName string) bool {
	for _, hint := range denyEnvironmentHints {
		if strings.Contains(lowerName, hint) {
			return true
		}
	}
	return false
}

func hasEnvironmentVariable(entries []string, name string) bool {
	for _, entry := range entries {
		if key, _, _ := strings.Cut(entry, "="); key == name {
			return true
		}
	}
	return false
}

// resolveShell picks the shell for new sessions.
func resolveShell(configured, requested string) string {
	if value := strings.TrimSpace(configured); value != "" && shellUsable(value) {
		return value
	}
	if value := strings.TrimSpace(requested); value != "" && shellUsable(value) {
		return value
	}
	if value := strings.TrimSpace(os.Getenv("SHELL")); value != "" && shellUsable(value) {
		return value
	}
	return "/bin/bash"
}

func shellUsable(path string) bool {
	if !filepath.IsAbs(path) {
		return false
	}
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

// resolveCWD validates a requested working directory, falling back to the
// user's home.
func resolveCWD(requested string) (string, error) {
	if value := strings.TrimSpace(requested); value != "" {
		if info, err := os.Stat(value); err == nil && info.IsDir() {
			return value, nil
		}
	}
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		return ".", nil
	}
	return home, nil
}

// shellCommand builds the sanitized exec arguments used by the tmux adapter.
func shellCommand(shell string) string {
	if shell == "" {
		return resolveShell("", "")
	}
	return fmt.Sprintf("%s", shell)
}