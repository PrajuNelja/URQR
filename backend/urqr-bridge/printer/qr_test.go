// Package printer — qr_test.go
// Unit tests for ESC/POS 2D QR Code commands (GS ( k) in qr.go.
package printer

import (
	"bytes"
	"strings"
	"testing"
)

func TestGSQRSelectModel(t *testing.T) {
	tests := []struct {
		name  string
		model QRModel
		want  []byte
	}{
		{"model 2", QRModel2, []byte{0x1D, 0x28, 0x6B, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00}},
		{"model 1", QRModel1, []byte{0x1D, 0x28, 0x6B, 0x04, 0x00, 0x31, 0x41, 0x31, 0x00}},
		{"invalid defaults to model 2", QRModel(99), []byte{0x1D, 0x28, 0x6B, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := GSQRSelectModel(tc.model)
			if !bytes.Equal(got, tc.want) {
				t.Errorf("GSQRSelectModel(%d) = % X, want % X", tc.model, got, tc.want)
			}
		})
	}
}

func TestGSQRSetSize(t *testing.T) {
	tests := []struct {
		name string
		size uint8
		want byte
	}{
		{"zero defaults to 6", 0, 6},
		{"valid 8", 8, 8},
		{"clamped max 16", 25, 16},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := GSQRSetSize(tc.size)
			want := []byte{0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x43, tc.want}
			if !bytes.Equal(got, want) {
				t.Errorf("GSQRSetSize(%d) = % X, want % X", tc.size, got, want)
			}
		})
	}
}

func TestGSQRSetErrorCorrection(t *testing.T) {
	tests := []struct {
		name  string
		level QRErrorCorrection
		want  byte
	}{
		{"level L", QRECL, 48},
		{"level M", QRECM, 49},
		{"level Q", QRECQ, 50},
		{"level H", QRECH, 51},
		{"invalid defaults to M", QRErrorCorrection(1), 49},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := GSQRSetErrorCorrection(tc.level)
			want := []byte{0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x45, tc.want}
			if !bytes.Equal(got, want) {
				t.Errorf("GSQRSetErrorCorrection(%d) = % X, want % X", tc.level, got, want)
			}
		})
	}
}

func TestGSQRStoreData_LengthEncodingAndValidation(t *testing.T) {
	url := "https://pos.urqr.in/h/HTLGRA0001/t/T-04"
	got, err := GSQRStoreData(url)
	if err != nil {
		t.Fatalf("GSQRStoreData unexpected error: %v", err)
	}

	p := len(url) + 3
	wantPrefix := []byte{0x1D, 0x28, 0x6B, byte(p & 0xFF), byte((p >> 8) & 0xFF), 0x31, 0x50, 0x30}
	if !bytes.HasPrefix(got, wantPrefix) {
		t.Fatalf("GSQRStoreData prefix = % X, want % X", got[:len(wantPrefix)], wantPrefix)
	}
	if string(got[len(wantPrefix):]) != url {
		t.Errorf("GSQRStoreData payload = %q, want %q", string(got[len(wantPrefix):]), url)
	}

	// Test >255 byte payload to verify pH high-byte encoding.
	longPayload := strings.Repeat("A", 300)
	longCmd, err := GSQRStoreData(longPayload)
	if err != nil {
		t.Fatalf("GSQRStoreData long unexpected error: %v", err)
	}
	if longCmd[3] != byte((303)&0xFF) || longCmd[4] != byte((303>>8)&0xFF) {
		t.Errorf("long payload pL/pH = [%02X %02X], want [%02X %02X]", longCmd[3], longCmd[4], byte(303&0xFF), byte(303>>8))
	}

	if _, err := GSQRStoreData(""); err == nil {
		t.Errorf("expected error for empty QR payload")
	}
	if _, err := GSQRStoreData(strings.Repeat("x", maxQRPayloadBytes+1)); err == nil {
		t.Errorf("expected error for oversized QR payload")
	}
}

func TestGSQRCode_FullSequence(t *testing.T) {
	payload := "https://order.urqr.in/h/GRA01/t/T-04"
	seq, err := GSQRCode(payload, 7, QRECQ)
	if err != nil {
		t.Fatalf("GSQRCode failed: %v", err)
	}

	if !bytes.Contains(seq, GSQRSelectModel(QRModel2)) {
		t.Errorf("missing QR model select command")
	}
	if !bytes.Contains(seq, GSQRSetSize(7)) {
		t.Errorf("missing QR size command")
	}
	if !bytes.Contains(seq, GSQRSetErrorCorrection(QRECQ)) {
		t.Errorf("missing QR error correction command")
	}
	if !bytes.Contains(seq, []byte(payload)) {
		t.Errorf("missing QR URL payload")
	}
	if !bytes.HasSuffix(seq, GSQRPrintSymbol()) {
		t.Errorf("QR sequence must end with GSQRPrintSymbol()")
	}
}
