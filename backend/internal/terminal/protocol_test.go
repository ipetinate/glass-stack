package terminal

import (
	"encoding/json"
	"testing"
)

func TestEncodeDecodeFrameRoundTrip(t *testing.T) {
	frame := EncodeFrame(OpOutput, []byte("hello terminal"))
	typ, payload, err := DecodeFrame(frame)
	if err != nil {
		t.Fatalf("decode: %v", err)
	}
	if typ != OpOutput {
		t.Fatalf("typ = %d, want %d", typ, OpOutput)
	}
	if string(payload) != "hello terminal" {
		t.Fatalf("payload = %q", string(payload))
	}
}

func TestDecodeFrameRejectsEmpty(t *testing.T) {
	if _, _, err := DecodeFrame(nil); err == nil {
		t.Fatal("expected error for empty frame")
	}
}

func TestEncodeDecodeResizeRoundTrip(t *testing.T) {
	frame := EncodeFrame(OpResize, EncodeResize(120, 32))
	typ, payload, err := DecodeFrame(frame)
	if err != nil {
		t.Fatalf("decode: %v", err)
	}
	if typ != OpResize {
		t.Fatalf("typ = %d", typ)
	}
	cols, rows, err := DecodeResize(payload)
	if err != nil {
		t.Fatalf("decode resize: %v", err)
	}
	if cols != 120 || rows != 32 {
		t.Fatalf("resize = %dx%d, want 120x32", cols, rows)
	}
}

func TestDecodeResizeRequiresFourBytes(t *testing.T) {
	if _, _, err := DecodeResize([]byte{0, 1}); err == nil {
		t.Fatal("expected error for short resize payload")
	}
}

func TestEncodeExitFrame(t *testing.T) {
	payload := EncodeExit(0, "sessão encerrada", ExitReasonExited)
	frame := EncodeFrame(OpExit, payload)
	typ, body, err := DecodeFrame(frame)
	if err != nil {
		t.Fatalf("decode: %v", err)
	}
	if typ != OpExit {
		t.Fatalf("typ = %d", typ)
	}
	var exit ExitFrame
	if err := json.Unmarshal(body, &exit); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if exit.Reason != ExitReasonExited || exit.Code != 0 || exit.Message == "" {
		t.Fatalf("exit frame = %+v", exit)
	}
}

func TestEncodeMetaFrame(t *testing.T) {
	payload := EncodeMeta(PaneInfo{Command: "npm", Path: "/home/demo/proj", Home: "/home/demo"})
	frame := EncodeFrame(OpMeta, payload)
	typ, body, err := DecodeFrame(frame)
	if err != nil {
		t.Fatalf("decode: %v", err)
	}
	if typ != OpMeta {
		t.Fatalf("typ = %d", typ)
	}
	var info PaneInfo
	if err := json.Unmarshal(body, &info); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if info.Command != "npm" || info.Path != "/home/demo/proj" || info.Home != "/home/demo" {
		t.Fatalf("meta frame = %+v", info)
	}
}

func TestClampSizeBounds(t *testing.T) {
	if got := clampSize(0); got != 1 {
		t.Fatalf("clampSize(0) = %d", got)
	}
	if got := clampSize(100_000); got != 65535 {
		t.Fatalf("clampSize(100000) = %d", got)
	}
	if got := clampSize(120); got != 120 {
		t.Fatalf("clampSize(120) = %d", got)
	}
}