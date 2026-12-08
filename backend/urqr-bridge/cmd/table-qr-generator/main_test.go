package main

import (
	"bytes"
	"testing"

	"github.com/nelja/urqr-bridge/printer"
)

func TestBuildStickerPayload_80mmAnd58mm(t *testing.T) {
	raw80, url80, err := buildStickerPayload("order.urqr.in", "HTLGRA0001", "T-04", "GRAND HORIZON", 80)
	if err != nil {
		t.Fatalf("buildStickerPayload 80mm failed: %v", err)
	}
	if url80 != "https://order.urqr.in/h/HTLGRA0001/t/T-04" {
		t.Errorf("unexpected url80 = %q", url80)
	}
	if !bytes.HasPrefix(raw80, printer.ESCInit()) || !bytes.HasSuffix(raw80, printer.GSFullCut()) {
		t.Errorf("80mm sticker missing ESC @ or GS V 0 framing")
	}

	raw58, _, err := buildStickerPayload("order.urqr.in", "HTLGRA0001", "T-04", "GRAND HORIZON", 58)
	if err != nil {
		t.Fatalf("buildStickerPayload 58mm failed: %v", err)
	}
	if len(raw58) == 0 {
		t.Errorf("58mm sticker returned empty payload")
	}
}

func TestBuildStickerPayload_ValidationError(t *testing.T) {
	if _, _, err := buildStickerPayload("", "HTLGRA0001", "T-04", "GRAND HORIZON", 80); err == nil {
		t.Errorf("expected validation error for empty host")
	}
}
