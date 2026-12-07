package terminal

import (
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
)

// SubprotocolName is the WebSocket subprotocol negotiated for terminal
// attach connections.
const SubprotocolName = "glass-stack-terminal.v1"

// Wire frame opcodes. Single binary messages: first byte is the type, the
// remainder is the payload.
const (
	OpInput  byte = 0x00
	OpResize byte = 0x01
	OpPing   byte = 0x02
	OpOutput byte = 0x03
	OpPong   byte = 0x04
	OpExit   byte = 0x05
	OpReplay byte = 0x06
	OpReset  byte = 0x07
	OpMeta   byte = 0x08
)

// maxChunkBytes caps a single output frame; larger PTY reads are split.
const maxChunkBytes = 64 * 1024

var (
	ErrProtocol = errors.New("protocolo do terminal inválido")
	ErrTooLarge = errors.New("mensagem excede o limite do protocolo")
)

// EncodeFrame wraps typ and payload into a single wire frame.
func EncodeFrame(typ byte, payload []byte) []byte {
	frame := make([]byte, 1+len(payload))
	frame[0] = typ
	copy(frame[1:], payload)
	return frame
}

// DecodeFrame validates a frame against protocol limits and returns its
// type and payload. Output frames are capped, direction does not matter here
// (the handler enforces sizing per direction).
func DecodeFrame(frame []byte) (byte, []byte, error) {
	if len(frame) == 0 {
		return 0, nil, ErrProtocol
	}
	if len(frame)-1 > maxChunkBytes {
		return 0, nil, ErrTooLarge
	}
	return frame[0], frame[1:], nil
}

// EncodeResize packs cols/rows as two big-endian uint16.
func EncodeResize(cols, rows int) []byte {
	frame := make([]byte, 4)
	binary.BigEndian.PutUint16(frame[0:2], uint16(cols))
	binary.BigEndian.PutUint16(frame[2:4], uint16(rows))
	return frame
}

// DecodeResize unpacks a resize payload.
func DecodeResize(payload []byte) (int, int, error) {
	if len(payload) != 4 {
		return 0, 0, ErrProtocol
	}
	return int(binary.BigEndian.Uint16(payload[0:2])), int(binary.BigEndian.Uint16(payload[2:4])), nil
}

// ExitFrame is the JSON payload of an OpExit message.
type ExitFrame struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
	Reason  string `json:"reason,omitempty"`
}

// EncodeExit marshals an exit frame.
func EncodeExit(code int, message, reason string) []byte {
	payload, _ := json.Marshal(ExitFrame{Code: code, Message: message, Reason: reason})
	return payload
}

// EncodeMeta marshals a pane-info snapshot frame.
func EncodeMeta(info PaneInfo) []byte {
	payload, _ := json.Marshal(info)
	return payload
}

func clampSize(value int) int {
	if value < 1 {
		return 1
	}
	if value > 65535 {
		return 65535
	}
	return value
}

func fmtErr(op string, err error) error {
	return fmt.Errorf("%s: %w", op, err)
}