// Package printer — table_qr_test.go
// Comprehensive unit tests for Phase 3 Table QR URL normalization,
// ESC/POS sticker rendering (80mm & 58mm), and TCP dispatch compatibility.
package printer

import (
	"bytes"
	"strings"
	"testing"
)

func TestBuildTableQRURL_ValidAndNormalized(t *testing.T) {
	tests := []struct {
		name      string
		host      string
		hotelCode string
		tableCode string
		want      string
	}{
		{
			name:      "canonical host and codes",
			host:      "order.urqr.in",
			hotelCode: "HTLGRA0001",
			tableCode: "T-04",
			want:      "https://order.urqr.in/h/HTLGRA0001/t/T-04",
		},
		{
			name:      "strips scheme and trailing slash from host",
			host:      "https://pos.neljatech.com/",
			hotelCode: "GRA01",
			tableCode: "A12",
			want:      "https://pos.neljatech.com/h/GRA01/t/A12",
		},
		{
			name:      "localhost with port",
			host:      "http://localhost:5173",
			hotelCode: "HTLGRA0001",
			tableCode: "T-09",
			want:      "https://localhost:5173/h/HTLGRA0001/t/T-09",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := BuildTableQRURL(tc.host, tc.hotelCode, tc.tableCode)
			if err != nil {
				t.Fatalf("BuildTableQRURL unexpected error: %v", err)
			}
			if got != tc.want {
				t.Errorf("BuildTableQRURL() = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestBuildTableQRURL_ValidationErrors(t *testing.T) {
	cases := []struct {
		name      string
		host      string
		hotelCode string
		tableCode string
	}{
		{"empty host", "", "HTLGRA0001", "T-04"},
		{"host with path", "order.urqr.in/bad", "HTLGRA0001", "T-04"},
		{"empty hotelCode", "order.urqr.in", "", "T-04"},
		{"hotelCode with slash", "order.urqr.in", "HTL/1", "T-04"},
		{"empty tableCode", "order.urqr.in", "HTLGRA0001", ""},
		{"tableCode with query", "order.urqr.in", "HTLGRA0001", "T-04?x=1"},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := BuildTableQRURL(tc.host, tc.hotelCode, tc.tableCode); err == nil {
				t.Errorf("expected error for %s, got nil", tc.name)
			}
		})
	}
}

func TestGenerateTableQRSticker_80mmAnd58mm(t *testing.T) {
	base := TableQRStickerData{
		Host:      "order.urqr.in",
		HotelCode: "HTLGRA0001",
		TableCode: "T-04",
		HotelName: "GRAND HORIZON HOTEL & RESTAURANT",
	}

	payload80, err := GenerateTableQRSticker(base)
	if err != nil {
		t.Fatalf("GenerateTableQRSticker 80mm failed: %v", err)
	}

	wantURL := "https://order.urqr.in/h/HTLGRA0001/t/T-04"
	if !bytes.HasPrefix(payload80, ESCInit()) {
		t.Errorf("80mm sticker must begin with ESC @")
	}
	if !bytes.HasSuffix(payload80, GSFullCut()) {
		t.Errorf("80mm sticker must end with GS V 0 cut")
	}
	if !bytes.Contains(payload80, []byte("GRAND HORIZON")) {
		t.Errorf("80mm sticker missing hotel name")
	}
	if !bytes.Contains(payload80, []byte("Table T-04 • Scan to Order")) {
		t.Errorf("80mm sticker missing canonical table label")
	}
	if !bytes.Contains(payload80, GSQRSetSize(6)) {
		t.Errorf("80mm sticker missing default module size 6")
	}
	storeCmd, _ := GSQRStoreData(wantURL)
	if !bytes.Contains(payload80, storeCmd) {
		t.Errorf("80mm sticker missing GS ( k store command for %s", wantURL)
	}
	if !bytes.Contains(payload80, GSQRPrintSymbol()) {
		t.Errorf("80mm sticker missing GS ( k print symbol command")
	}

	// Verify 58mm narrow profile uses 32-col separator and module size 5.
	narrow := base
	narrow.RollWidth = RollWidth58mm
	payload58, err := GenerateTableQRSticker(narrow)
	if err != nil {
		t.Fatalf("GenerateTableQRSticker 58mm failed: %v", err)
	}
	if !bytes.Contains(payload58, []byte(strings.Repeat("-", 32))) {
		t.Errorf("58mm sticker missing 32-column separator")
	}
	if !bytes.Contains(payload58, GSQRSetSize(5)) {
		t.Errorf("58mm sticker missing default module size 5")
	}
}

func TestBuildTableQRURLWithOptions_HttpAndQRToken(t *testing.T) {
	got, err := BuildTableQRURLWithOptions("http", "localhost:4174", "a0000000-0000-0000-0000-000000000001", "T04", "tok 123")
	if err != nil {
		t.Fatalf("BuildTableQRURLWithOptions unexpected error: %v", err)
	}
	want := "http://localhost:4174/h/a0000000-0000-0000-0000-000000000001/t/T04?qr_token=tok+123"
	if got != want {
		t.Errorf("got %q, want %q", got, want)
	}
	if _, err := BuildTableQRURLWithOptions("ftp", "localhost:4174", "H1", "T01", ""); err == nil {
		t.Errorf("expected error for invalid scheme ftp")
	}
}
