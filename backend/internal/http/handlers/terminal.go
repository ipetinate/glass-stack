package handlers

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/coder/websocket"

	"github.com/ipetinate/glass-stack/backend/internal/auth"
	"github.com/ipetinate/glass-stack/backend/internal/terminal"
)

// TerminalHandler exposes REST session CRUD and the WebSocket attach pump.
type TerminalHandler struct {
	registry       *terminal.Registry
	auth           *auth.Service
	allowedOrigins []string
	logger         *slog.Logger
}

// attachOpenTimeout bounds how long the open path (tmux attach + screen
// capture) may take before the handler gives up and lets the client reconnect.
const attachOpenTimeout = 10 * time.Second

func NewTerminalHandler(
	registry *terminal.Registry,
	authService *auth.Service,
	allowedOrigins []string,
	logger *slog.Logger,
) *TerminalHandler {
	return &TerminalHandler{
		registry:       registry,
		auth:           authService,
		allowedOrigins: allowedOrigins,
		logger:         logger,
	}
}

func (h *TerminalHandler) Capabilities(response http.ResponseWriter, request *http.Request) {
	writeJSON(response, http.StatusOK, h.registry.Capabilities(request.Context()))
}

func (h *TerminalHandler) CreateSession(response http.ResponseWriter, request *http.Request, userID string) {
	var payload struct {
		Title string `json:"title"`
		CWD   string `json:"cwd"`
		Shell string `json:"shell"`
		Cols  int    `json:"cols"`
		Rows  int    `json:"rows"`
	}
	if err := decodeJSON(request, &payload); err != nil {
		writeTerminalError(response, http.StatusUnprocessableEntity, "invalid_input", "Payload inválido.")
		return
	}
	session, err := h.registry.Create(request.Context(), userID, terminal.CreateInput{
		Title: payload.Title,
		CWD:   payload.CWD,
		Shell: payload.Shell,
		Cols:  payload.Cols,
		Rows:  payload.Rows,
	})
	if err != nil {
		writeTerminalServiceError(response, err)
		return
	}
	writeJSON(response, http.StatusCreated, sessionView(session))
}

func (h *TerminalHandler) ListSessions(response http.ResponseWriter, request *http.Request, userID string) {
	sessions, err := h.registry.List(request.Context(), userID)
	if err != nil {
		writeTerminalServiceError(response, err)
		return
	}
	view := make([]map[string]any, 0, len(sessions))
	for _, session := range sessions {
		view = append(view, sessionView(session))
	}
	writeJSON(response, http.StatusOK, map[string]any{"sessions": view})
}

func (h *TerminalHandler) GetSession(response http.ResponseWriter, request *http.Request, userID, sessionID string) {
	session, err := h.registry.Get(request.Context(), userID, sessionID)
	if err != nil {
		writeTerminalServiceError(response, err)
		return
	}
	writeJSON(response, http.StatusOK, sessionView(session))
}

func (h *TerminalHandler) KillSession(response http.ResponseWriter, request *http.Request, userID, sessionID string) {
	if err := h.registry.Kill(request.Context(), userID, sessionID); err != nil {
		writeTerminalServiceError(response, err)
		return
	}
	if h.logger != nil {
		h.logger.Info("terminal session closed", "sessionID", sessionID)
	}
	response.WriteHeader(http.StatusNoContent)
}

func (h *TerminalHandler) UpdateSession(response http.ResponseWriter, request *http.Request, userID, sessionID string) {
	var payload struct {
		Title       *string `json:"title"`
		Icon        *string `json:"icon"`
		Background  *string `json:"background"`
		TitleLocked bool    `json:"titleLocked"`
		Clear       bool    `json:"clear"`
	}
	if err := decodeJSON(request, &payload); err != nil {
		writeTerminalError(response, http.StatusUnprocessableEntity, "invalid_input", "Payload inválido.")
		return
	}
	session, err := h.registry.Update(request.Context(), userID, sessionID, terminal.SessionUpdate{
		Title:       payload.Title,
		Icon:        payload.Icon,
		Background:  payload.Background,
		TitleLocked: payload.TitleLocked,
		Clear:       payload.Clear,
	})
	if err != nil {
		writeTerminalServiceError(response, err)
		return
	}
	writeJSON(response, http.StatusOK, sessionView(session))
}

// Attach upgrades the request to the terminal WebSocket. CSRF must be proven
// via the X-CSRF-Token header or the csrf query parameter, since browsers
// cannot send custom headers on a WebSocket handshake.
func (h *TerminalHandler) Attach(response http.ResponseWriter, request *http.Request, sessionUser auth.SessionUser, sessionID string) {
	token := request.Header.Get("X-CSRF-Token")
	if token == "" {
		token = request.URL.Query().Get("csrf")
	}
	if !h.auth.ValidateCSRF(sessionUser.Session, token) {
		writeTerminalError(response, http.StatusForbidden, "csrf_rejected", "The request could not be verified.")
		return
	}

	ws, err := websocket.Accept(response, request, &websocket.AcceptOptions{
		Subprotocols:    []string{terminal.SubprotocolName},
		OriginPatterns:  h.allowedOrigins,
	})
	if err != nil {
		return
	}
	if ws.Subprotocol() != terminal.SubprotocolName {
		_ = ws.Close(websocket.StatusPolicyViolation, "subprotocol não suportado")
		return
	}
	ws.SetReadLimit(64 * 1024)

	cols, rows := terminal.DefaultCols, terminal.DefaultRows
	if raw := request.URL.Query().Get("cols"); raw != "" {
		if value, parseErr := strconv.Atoi(raw); parseErr == nil && value > 0 {
			cols = value
		}
	}
	if raw := request.URL.Query().Get("rows"); raw != "" {
		if value, parseErr := strconv.Atoi(raw); parseErr == nil && value > 0 {
			rows = value
		}
	}

	attachCtx, cancelAttach := context.WithTimeout(request.Context(), attachOpenTimeout)
	defer cancelAttach()
	attach, err := h.registry.Attach(attachCtx, sessionUser.User.ID, sessionID, cols, rows)
	if err != nil {
		if h.logger != nil {
			h.logger.Warn("terminal attach failed", "sessionID", sessionID, "userID", sessionUser.User.ID, "error", err)
		}
		h.writeAttachError(ws, err)
		_ = ws.Close(websocket.StatusPolicyViolation, "attach_failed")
		return
	}
	if h.logger != nil {
		h.logger.Info("terminal attach", "sessionID", sessionID, "userID", sessionUser.User.ID)
	}
	defer attach.Close()
	defer ws.Close(websocket.StatusNormalClosure, "")

	start := time.Now()
	if err := ws.Write(request.Context(), websocket.MessageBinary, terminal.EncodeFrame(terminal.OpReset, nil)); err != nil {
		return
	}
	if h.logger != nil {
		h.logger.Info("terminal reset written", "sessionID", sessionID, "elapsed", time.Since(start).String())
	}
	if replay := attach.Replay(); len(replay) > 0 {
		if err := ws.Write(request.Context(), websocket.MessageBinary, terminal.EncodeFrame(terminal.OpReplay, replay)); err != nil {
			if h.logger != nil {
				h.logger.Warn("terminal replay write failed", "sessionID", sessionID, "error", err)
			}
			return
		}
	}
	if h.logger != nil {
		h.logger.Info("terminal replay written", "sessionID", sessionID, "bytes", len(attach.Replay()), "elapsed", time.Since(start).String())
	}
	h.pump(request.Context(), ws, attach)
}

func (h *TerminalHandler) writeAttachError(ws *websocket.Conn, err error) {
	message := "não foi possível anexar à sessão"
	switch {
	case errors.Is(err, terminal.ErrSessionEnded):
		message = "sessão encerrada"
	case errors.Is(err, terminal.ErrUnavailable):
		message = "terminal indisponível no host"
	}
	_ = ws.Write(
		context.Background(),
		websocket.MessageBinary,
		terminal.EncodeFrame(terminal.OpExit, terminal.EncodeExit(0, message, "")))
}

// metaSendInterval is how often an attached pump pushes a fresh pane-info
// snapshot so clients can derive live tab titles.
const metaSendInterval = 2 * time.Second

// pump moves bytes between the pty stream and the socket until the session
// ends, the socket dies, or a takeover happens.
func (h *TerminalHandler) pump(parent context.Context, ws *websocket.Conn, attach *terminal.Attach) {
	pumpCtx, cancel := context.WithCancel(parent)
	defer cancel()

	writer := &serialWebSocketWriter{conn: ws}
	out := terminal.NewOutbox(attach.PendingCapacity())

	ptyDone := make(chan struct{})
	go func() {
		defer close(ptyDone)
		buffer := make([]byte, 32*1024)
		for {
			count, err := attach.Read(buffer)
			if count > 0 {
				chunk := make([]byte, count)
				copy(chunk, buffer[:count])
				out.Put(chunk)
			}
			if err != nil {
				return
			}
		}
	}()

	metaDone := make(chan struct{})
	go func() {
		defer close(metaDone)
		ticker := time.NewTicker(metaSendInterval)
		defer ticker.Stop()
		for {
			select {
			case <-pumpCtx.Done():
				return
			case <-ticker.C:
				info, infoErr := h.registry.PaneInfo(context.Background(), attach.Session().ID)
				if infoErr != nil {
					continue
				}
				if err := writer.write(context.Background(), terminal.OpMeta, terminal.EncodeMeta(info)); err != nil {
					return
				}
			}
		}
	}()

	infoCh := make(chan terminal.ExitInfo, 1)
	go func() {
		infoCh <- attach.WaitExit(pumpCtx)
	}()

	watchDone := make(chan struct{})
	go func() {
		defer close(watchDone)
		<-ptyDone
		cancel()
	}()

	writeDone := make(chan struct{})
	go func() {
		defer close(writeDone)
		for {
			chunk, ok := out.Pop()
			if !ok {
				return
			}
			if err := writer.write(pumpCtx, terminal.OpOutput, chunk); err != nil {
				return
			}
		}
	}()

	readLoop:
	for {
		messageType, payload, err := ws.Read(pumpCtx)
		if err != nil {
			break
		}
		if messageType != websocket.MessageBinary {
			_ = writer.write(context.Background(), terminal.OpExit,
				terminal.EncodeExit(0, "protocolo inválido", ""))
			break
		}
		opcode, data, frameErr := terminal.DecodeFrame(payload)
		if frameErr != nil {
			break
		}
		switch opcode {
		case terminal.OpInput:
			if len(data) == 0 {
				continue
			}
			_ = attach.Write(data)
		case terminal.OpResize:
			cols, rows, resizeErr := terminal.DecodeResize(data)
			if resizeErr == nil {
				_ = attach.Resize(cols, rows)
			}
		case terminal.OpPing:
			_ = writer.write(context.Background(), terminal.OpPong, nil)
		default:
			break readLoop
		}
	}

	out.Close()
	attach.Close()
	<-watchDone
	<-metaDone
	<-writeDone
	info := <-infoCh
	_ = writer.write(context.Background(), terminal.OpExit,
		terminal.EncodeExit(info.Code, info.Message, info.Reason))
}

// serialWebSocketWriter keeps every frame write behind a single mutex, as
// coder/websocket allows only one writer at a time.
type serialWebSocketWriter struct {
	conn *websocket.Conn
	mu   sync.Mutex
}

func (w *serialWebSocketWriter) write(ctx context.Context, opcode byte, payload []byte) error {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.conn.Write(
		ctx,
		websocket.MessageBinary,
		terminal.EncodeFrame(opcode, payload),
	)
}

// writerQueue helpers removed; the shared bounded queue lives in
// internal/terminal (Outbox).

func sessionView(session terminal.Session) map[string]any {
	return map[string]any{
		"id":          session.ID,
		"title":       session.Title,
		"cwd":         session.CWD,
		"shell":       session.Shell,
		"cols":        session.Cols,
		"rows":        session.Rows,
		"status":      session.Status,
		"exitCode":    session.ExitCode,
		"exitMessage": session.ExitMessage,
		"icon":        session.CustomIcon,
		"titleLocked": session.TitleLocked,
		"background":  session.Background,
		"createdAt":   session.CreatedAt.UTC(),
		"updatedAt":   session.UpdatedAt.UTC(),
	}
}

func writeTerminalServiceError(response http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, terminal.ErrNotFound):
		writeTerminalError(response, http.StatusNotFound, "session_not_found", "Sessão não encontrada.")
	case errors.Is(err, terminal.ErrLimitExceeded):
		writeTerminalError(response, http.StatusConflict, "session_limit_reached", "Limite de sessões atingido.")
	case errors.Is(err, terminal.ErrSessionEnded):
		writeTerminalError(response, http.StatusConflict, "session_ended", "Sessão já encerrada.")
	case errors.Is(err, terminal.ErrUnavailable):
		writeTerminalError(response, http.StatusServiceUnavailable, "terminal_unavailable", "Terminal indisponível no host.")
	default:
		writeTerminalError(response, http.StatusInternalServerError, "internal_error", "The request could not be completed.")
	}
}

func writeTerminalError(response http.ResponseWriter, status int, code, message string) {
	writeJSON(response, status, map[string]any{
		"code":    code,
		"message": message,
	})
}