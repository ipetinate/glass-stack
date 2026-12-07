# Terminal Bridge Architecture

## Overview

GlassStack provides a full interactive shell on the host inside the browser. The
terminal is **not** a WebSocket attached directly to a process: sessions are
owned by the daemon and live independently of any browser window. A browser tab
*attaches* to a session; closing the tab detaches, and re-opening the tab, a page
refresh, or a login from another machine re-attaches to the same session. This is
what the product means by "um terminal que não expira": an open tab stays
connected, and sessions survive page reloads and re-logins on other machines.

The bridge is intentionally robust: it is the highest-touch surface of the
control plane (arbitrary interactive commands, full-screen editors, long
streams). The design therefore reuses **tmux as the session backbone** instead of
owning terminal-grid replay logic in Go.

## Decisions (accepted)

| Decision | Value |
|---|---|
| Backbone | Per-session **tmux** session driven through a Go-allocated PTY (`creack/pty`) |
| Session ownership | Daemon-side registry, persisted in SQLite (`terminal_sessions`) |
| Closing a tab | User-initiated close **terminates** the session (after front-end confirmation warning that history/output is lost) |
| Refresh / re-login | Sessions survive; front-end rebuilds tabs from `GET /terminal/sessions` |
| Daemon restart | **Resurrect**: sessions are re-created from SQLite (fresh shell + replayed last screen); in-flight processes are not restored |
| Orphaned sessions | Killed after 7 days with no attached browser (safety net; no per-request expiry) |
| Logout | Preserves sessions; forced auth revocation kills the user's sessions |
| Transport | WebSocket only (`/api/v1/terminal/sessions/{id}/attach`), REST for session CRUD (D-002) |
| In-container console (`docker exec`) | Reuses this infrastructure later; out of scope for now |

The persistent-session choice is a deliberate departure from the early
"bounded sessions" framing of `US-021`: bounds come from hard limits (max
sessions per user), the orphan sweeper, and forced revocation, not from short
idle timeouts.

## High-Level Architecture

```
┌──────────────────────────────────────────────────────────────────────┐
│  Browser SPA (frontend)                                               │
│  modules/terminal                                                     │
│  ├─ Zustand store: tabs ↔ sessions                                    │
│  ├─ REST client  → create / list / get / kill session                 │
│  └─ WS client     → attach (input / output / resize / ping-pong)      │
└───────────────┬────────────────────────────────────────────┬───────────┘
                │ REST  /api/v1/terminal/sessions{/id}        │ WS attach + keepalive
                ▼                                             ▼
┌──────────────────────────────────────────────────────────────────────┐
│  HTTP handlers (internal/http/handlers/terminal.go)                    │
│  auth session + CSRF header + origin + RequireRole(admin, operator)   │
└──────────────────────────────────┬────────────────────────────────────┘
                                   ▼
┌────────────────────────────────────────────────────────────────────────┐
│  Terminal service (internal/terminal)                                   │
│  Registry     — owner-scoped session table, limits, orphan sweeper,     │
│                 resurrect on boot                                       │
│  Session      — one tmux session + one Go PTY; attach fan-out, back-    │
│                 pressure, exit propagation                              │
│  Protocol     — framed binary wire messages (v1)                        │
│  Store        — SQLite terminal_sessions (durable registry reference)   │
│  Adapter      — tmux CLI (probe, new-session, attach, capture-pane,     │
│                 resize, kill) implemented over a PTY-child process      │
└──────────────────────────────────┬──────────────────────────────────────┘
                                   ▼
                        Host: tmux + user shell
```

## Session lifecycle

```
open tab ──POST /sessions──▶ create (SQLite row + `tmux new-session -d`)
    │
    └─▶ WS attach ──▶ RESET + REPLAY(capture-pane screen) ──▶ live OUTPUT
         │
         ├─ tab closes (user)   → DELETE /sessions/{id} → `tmux kill-session`, row deleted
         ├─ tab closes (crash)  → detach, session survives → orphan → sweeper@7d
         ├─ page refresh        → GET /sessions rebuilds tab → re-attach (takeover)
         ├─ re-login other node → same, sessions owned by user (not by browser)
         └─ daemon restart      → resurrect: rows re-read, tmux sessions re-created,
                                  last captured screen replayed on next attach
```

Key rules

- A session has a **single live attachment** at a time. A new attach (e.g. after
  a refresh that raced the old socket) takes over and the previous attachment is
  detached with a notice. This keeps PTY input unambiguous.
- Attach requires the session's owner id and an authenticated admin/operator.
- The daemon performs **no idle timeout**; connection longevity is ensured by
  application + protocol ping-pong. Bounds come from `maxSessionsPerUser`, the
  orphan sweeper, and forced auth revocation.

## The tmux bridge

The daemon is a transport gateway. For every session it runs a tmux child:
`tmux attach -t <target>` under a PTY allocated by `github.com/creack/pty`. tmux
owns the terminal grid, scrollback, alternate screen, and resize; the Go process
only moves bytes between the PTY and the attached WebSocket clients.

- **Spawn**: `tmux new-session -d -s <id> -c <cwd> -x <cols> -y <rows> <shell>`
  from sanitized environment (`TERM=xterm-256color`, `LANG` preserved, sensitive
  variables stripped).
- **Attach**: allocate PTY, start `tmux attach -t <id>`, set PTY window size to
  the browser's `cols`/`rows`. Before streaming live output, send `RESET` then
  `REPLAY` built from `tmux capture-pane -ep -S -<scrollback>` so the client
  redraws an exact screen, including everything printed while detached.
- **Resize**: set the PTY `Winsize`; tmux follows the client's window.
- **Detach**: kill the attach client (`SIGINT`/process kill); `tmux detach`
  leaves the tmux session alive and re-capturable.
- **Exit**: when the shell exits, the tmux session ends (`window-close`), the
  child exits, and the daemon broadcasts an `EXIT` frame with the exit code.
- **Resurrect**: at boot the daemon reads `terminal_sessions` and re-issues
  `tmux new-session -d` for each row, then captures the persisted screen tail.
  Live processes from before the restart are not restored (documented warning in
  the UI).

### Backpressure

Output is fanned out to attachments through per-attachment bounded queues. A slow
client drops oldest chunks (frame drop) instead of blocking the PTY read pump.
Input from the client is written to the PTY synchronously (single writer), with
a per-message size cap.

## Wire protocol (subprotocol `glass-stack-terminal.v1`)

Single binary messages. First byte selects the type; remainder is the payload.

| Opcode | Direction | Payload | Meaning |
|--------|-----------|---------|---------|
| `0x00` | C→S | bytes | PTY input |
| `0x01` | C→S | `uint16 cols, uint16 rows` (big endian) | Resize |
| `0x02` | C→S | — | Application ping |
| `0x03` | S→C | bytes | PTY output |
| `0x04` | S→C | — | Application pong |
| `0x05` | S→C | JSON `{code, message}` | Session exited / error |
| `0x06` | S→C | bytes | Replay block (screen snapshot; written after RESET) |
| `0x07` | S→C | — | Reset terminal (client runs `term.reset()`) |

Ping cadence is 25 s; the client reconnects with exponential backoff when the
socket dies. WebSocket-level ping/pong is also enabled so proxies never consider
the connection idle.

## Backend files

| File | Responsibility |
|------|---------------|
| `internal/terminal/session.go` | `Session` model, attach/detach, input pump, exit propagation |
| `internal/terminal/registry.go` | Owner-scoped registry, limits, attach takeover, orphan sweeper, resurrect |
| `internal/terminal/tmux.go` | `Backend` adapter over tmux CLI + `creack/pty` (probe, create, capture, resize, kill) |
| `internal/terminal/command.go` | Secure shell command construction, environment sanitization |
| `internal/terminal/protocol.go` | Wire frame encoding/decoding |
| `internal/terminal/store.go` | `Store` interface + SQLite-backed persistence |
| `internal/platform/database/migrations/005_terminal.sql` | `terminal_sessions` table |
| `internal/terminal/probe.go` | tmux capability probe (path + minimum version) |
| `internal/http/handlers/terminal.go` | REST handlers + WebSocket attach handler |
| `internal/http/routes.go` | `/api/v1/terminal/...` route registration (protected, roles) |
| `internal/app/composer.go` | Create service, wire store + backend, start sweeper/resurrect |
| `scripts/provision-tmux.sh` | Install tmux (Debian/Ubuntu, idempotent); daemon startup guard |

## Configuration

| Variable | Default | Meaning |
|----------|---------|---------|
| `GLASS_TERMINAL_TMUX_PATH` | `tmux` | tmux binary (auto-probed) |
| `GLASS_TERMINAL_SHELL` | `$SHELL` or `/bin/bash` | Login shell for new sessions |
| `GLASS_TERMINAL_MAX_SESSIONS_PER_USER` | 8 | Hard bound on concurrent sessions per user |
| `GLASS_TERMINAL_ORPHAN_TTL_HOURS` | 168 (7d) | Kill sessions with no attachment after this |
| `GLASS_TERMINAL_SCROLLBACK_LINES` | 2000 | Lines `capture-pane -S` replays on attach |
| `GLASS_TERMINAL_MAX_PENDING_BYTES` | 524288 | Per-attachment outbound queue cap |

Terminal content is **never** written to logs, audit events, or error responses.

## API endpoints

All require an authenticated session + CSRF header + admin/operator role.

| Method | Endpoint | Purpose |
|--------|----------|---------|
| `POST` | `/api/v1/terminal/sessions` | Create session `{cwd?, shell?}` → `{id, title, createdAt, status}` |
| `GET` | `/api/v1/terminal/sessions` | List the caller's sessions (tab restore, other machines) |
| `GET` | `/api/v1/terminal/sessions/{id}` | Session detail (title, status, exit info) |
| `DELETE` | `/api/v1/terminal/sessions/{id}` | Kill session + tmux target (terminal lost warning on client) |
| `GET` | `/api/v1/terminal/sessions/{id}/attach` | WebSocket attach (subprotocol `glass-stack-terminal.v1`) |
| `GET` | `/api/v1/terminal/capabilities` | tmux availability/version (status bar + first-run hint) |

## Data model (migration `005_terminal.sql`)

```sql
terminal_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  cwd TEXT NOT NULL DEFAULT '',
  shell TEXT NOT NULL DEFAULT '',
  cols INTEGER NOT NULL DEFAULT 80,
  rows INTEGER NOT NULL DEFAULT 24,
  status TEXT NOT NULL CHECK (status IN ('running', 'exited')),
  exit_code INTEGER NOT NULL DEFAULT -1,
  exit_message TEXT NOT NULL DEFAULT '',
  screen_tail TEXT NOT NULL DEFAULT '',     -- last captured screen (resurrect/attach replay)
  created_at TEXT NOT NULL,
  last_attached_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

## Security

- Route group applies `RequireAuthentication` + `RequireCSRF` (verified on the
  WebSocket handshake via the `X-CSRF-Token` header) + origin checks +
  `RequireRole(auth.RoleAdmin, auth.RoleOperator)`. Viewers are denied by default.
- Sessions are scoped to their owner; a caller can only list/attach/kill their own.
- Shell environment is sanitized: `TERM` fixed, sensitive variables removed
  before `new-session`.
- Session creation is rate-limited (spawn storms are a fork-bomb surface).
- Content never enters audit/logs; audit emits only `terminal.open`,
  `terminal.attach`, `terminal.detach`, `terminal.close` metadata.
- Every WebSocket frame is treated as untrusted; message size is capped and the
  protocol is versioned via subprotocol name.

## Frontend module

```text
frontend/src/modules/terminal/
  api/terminal.ts                 # REST client + WS attach (reconnect, keepalive)
  stores/terminal-store.ts        # Zustand: tabs ↔ sessions, statuses
  components/
    TerminalView.tsx              # xterm mount, fit, theme, keyboard → plugin
    TerminalStatusBar.tsx         # session state badges
    TerminalPanel.tsx             # tab body surface (full-bleed, no fake chrome)
    ConfirmCloseDialog.tsx        # "fechar encerra a sessão; histórico será perdido"
  pages/TerminalPage/             # window + tab bar + active panel
```

Key behavior

- `TerminalPage` mounts a tab bar (reusing `core/components/foundation/Tabs`)
  and, on first render, hydrates tabs from `GET /terminal/sessions` so a refresh
  or a login from another machine restores every open session.
- Each tab renders `TerminalView` **directly in the tab body** — no extra
  background box or rounded frame around the emulator; the xterm surface fills
  the panel. The panel's content padding is zeroed for terminal tabs.
- Interaction completeness is the bar: selection copy + paste, double-click
  copy, context menu (copy/paste/clear), search (Ctrl+Shift+F), clickable web
  links, monospace font with ligatures, glass dark/light theme synced to app
  tokens, `@xterm/addon-fit` resize, and `Unicode11`.
- Status badges: connecting / connected / reconnecting / session ended
  (sessão encerrada), plus reconnection with exponential backoff.
- Closing a tab runs a confirmation dialog that states the session and its
  history/output will be terminated.

## Testing strategy

- `internal/terminal` — protocol unit tests (frame encode/decode, limits);
  registry tests with a fake `Backend`/store (limits, takeover, orphan sweeper,
  resurrect); command tests for environment sanitization.
- `internal/http/handlers` — handler/route integration tests for
  `/api/v1/terminal/sessions` CRUD + attach (auth + CSRF + role + ownership) on
  a fake backend, mirroring `routes_integration_test.go`.
- Real-tmux smoke coverage gated by the `integration` build tag and
  `scripts/terminal-smoke.sh`; read-only probes skip when tmux is missing.
- Frontend — store tests (hydration, close flow), `TerminalView` mount with
  mocked WebSocket, and confirmation-dialog behavior.