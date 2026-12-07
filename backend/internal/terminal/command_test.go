package terminal

import (
	"strings"
	"testing"
)

func TestSanitizedEnvironmentRemovesSecrets(t *testing.T) {
	t.Setenv("GLASS_MASTER_KEY", "supersecret")
	t.Setenv("API_TOKEN", "tok")
	t.Setenv("DB_PASSWORD", "hunter2")
	t.Setenv("AWS_SECRET_ACCESS_KEY", "key")
	t.Setenv("MY_APP_CLIENT_SECRET", "sec")
	t.Setenv("COLUMNS", "300")
	t.Setenv("LINES", "50")
	t.Setenv("TERM", "vt100")

	sanitized := sanitizedEnvironment()
	env := strings.Join(sanitized, "\n")
	lower := strings.ToLower(env)

	for _, denied := range []string{
		"glass_master_key", "api_token", "db_password",
		"secret_access_key", "client_secret",
	} {
		if strings.Contains(lower, denied) {
			t.Fatalf("denied env var survived: %s", denied)
		}
	}
	if strings.Contains(lower, "columns=") || strings.Contains(lower, "lines=") {
		t.Fatalf("sizing override survived:\n%s", env)
	}
	if !strings.Contains(env, "TERM=xterm-256color") {
		t.Fatalf("expected TERM=xterm-256color:\n%s", env)
	}
}

func TestSanitizedEnvironmentKeepsBenignVars(t *testing.T) {
	t.Setenv("LANG", "pt_BR.UTF-8")
	t.Setenv("HOME", "/home/glassy")
	t.Setenv("PATH", "/usr/bin:/bin")

	sanitized := sanitizedEnvironment()
	env := strings.Join(sanitized, "\n")
	if !strings.Contains(env, "HOME=") || !strings.Contains(env, "PATH=") {
		t.Fatalf("benign vars dropped:\n%s", env)
	}
	if !strings.Contains(env, "LANG=pt_BR.UTF-8") {
		t.Fatalf("existing LANG should be preserved:\n%s", env)
	}
}

func TestResolveShellFallbacks(t *testing.T) {
	if got := resolveShell("", ""); got == "" {
		t.Fatal("expected a shell fallback")
	}
	if got := resolveShell("/bin/sh", ""); got != "/bin/sh" {
		t.Fatalf("configured shell = %q", got)
	}
	if got := resolveShell("", "/bin/sh"); got != "/bin/sh" {
		t.Fatalf("requested shell = %q", got)
	}
	if got := resolveShell("/bin/sh", "/bin/bash"); got != "/bin/sh" {
		t.Fatalf("configured should win, got %q", got)
	}
}

func TestResolveCWDDefaultsToHome(t *testing.T) {
	home, err := resolveCWD("")
	if err != nil {
		t.Fatalf("resolve empty cwd: %v", err)
	}
	if home == "" {
		t.Fatal("expected a home directory fallback")
	}
}