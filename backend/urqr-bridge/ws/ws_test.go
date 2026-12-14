// Package ws â€” ws_test.go
// Tests the WebSocket server, contract deserialization, status event broadcasts,
// and end-to-end receipt print dispatching.
package ws

import (
	"context"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

// MockPrinter implements printer.Printer for unit tests.
type MockPrinter struct {
	sentBytes []byte
	latency   time.Duration
	err       error
}

func (m *MockPrinter) Send(data []byte) (time.Duration, error) {
	if m.err != nil {
		return 0, m.err
	}
	m.sentBytes = append(m.sentBytes, data...)
	return m.latency, nil
}

func (m *MockPrinter) Addr() string { return "mock:9100" }
func (m *MockPrinter) Close() error { return nil }

func samplePrintPayload() string {
	return `{
		"action": "print",
		"orderId": "ord_12345678",
		"tenantId": "249700d6-6d33-4873-8899-1ed8b1b3f59e",
		"billNumber": "#1042",
		"tableNumber": "T-04",
		"serverName": "Prajwal",
		"paymentMode": "Cash",
            "openCashDrawer": true,
		"timestamp": "25-Nov-2026 12:45 PM",
		"store": {
			"name": "URQR GOURMET",
			"branch": "Indiranagar",
			"gstin": "29AAAAA0000A1Z5"
		},
		"items": [
			{
				"name": "Butter Chicken Special Gravy",
				"quantity": 2,
				"unitPrice": 240.00,
				"totalPrice": 480.00
			},
			{
				"name": "Garlic Naan",
				"quantity": 3,
				"unitPrice": 40.00,
				"totalPrice": 120.00
			}
		],
		"taxes": {
			"cgst": 15.00,
			"cgstRate": 2.5,
			"sgst": 15.00,
			"sgstRate": 2.5,
			"totalTax": 30.00
		},
		"totals": {
			"subtotal": 600.00,
			"tax": 30.00,
			"grandTotal": 630.00
		},
		"rollWidth": 80
	}`
}

func TestDeserializePrintRequest_Valid(t *testing.T) {
	raw := []byte(samplePrintPayload())
	req, err := DeserializePrintRequest(raw)
	if err != nil {
		t.Fatalf("Failed to deserialize valid request: %v", err)
	}

	if req.OrderID != "ord_12345678" {
		t.Errorf("Expected OrderID ord_12345678, got %s", req.OrderID)
	}
	if req.TenantID != "249700d6-6d33-4873-8899-1ed8b1b3f59e" {
		t.Errorf("Expected TenantID match, got %s", req.TenantID)
	}
	if len(req.Items) != 2 {
		t.Errorf("Expected 2 items, got %d", len(req.Items))
	}
	if req.Totals.GrandTotal != 630.00 {
		t.Errorf("Expected GrandTotal 630.00, got %.2f", req.Totals.GrandTotal)
	}
}

func TestDeserializePrintRequest_MissingFields(t *testing.T) {
	badJSON := `{"tenantId": "123"}` // Missing orderId and items
	_, err := DeserializePrintRequest([]byte(badJSON))
	if err == nil {
		t.Fatalf("Expected error for missing orderId, got nil")
	}
}

func TestShouldPulseCashDrawerOnlyForCashPrints(t *testing.T) {
	tests := []struct {
		name string
		req  PrintRequest
		want bool
	}{
		{
			name: "cash checkout",
			req:  PrintRequest{Action: "print", PaymentMode: "Cash", OpenCashDrawer: true},
			want: true,
		},
		{
			name: "explicit drawer flag",
			req:  PrintRequest{Action: "print", OpenCashDrawer: true},
			want: true,
		},
		{
			name: "case-insensitive print action with drawer flag",
			req:  PrintRequest{Action: " PRINT ", PaymentMode: "cash", OpenCashDrawer: true},
			want: true,
		},
		{
			name: "cash without drawer flag",
			req:  PrintRequest{Action: "print", PaymentMode: "Cash"},
			want: false,
		},
		{
			name: "UPI checkout",
			req:  PrintRequest{Action: "print", PaymentMode: "UPI", OpenCashDrawer: false},
			want: false,
		},
		{
			name: "CARD checkout",
			req:  PrintRequest{Action: "print", PaymentMode: "CARD", OpenCashDrawer: false},
			want: false,
		},
		{
			name: "cash reprint",
			req:  PrintRequest{Action: "reprint", PaymentMode: "Cash", OpenCashDrawer: true},
			want: false,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := shouldPulseCashDrawer(&tc.req); got != tc.want {
				t.Fatalf("shouldPulseCashDrawer() = %t, want %t", got, tc.want)
			}
		})
	}
}
func TestWebSocketServer_EndToEnd(t *testing.T) {
	mock := &MockPrinter{latency: 2 * time.Millisecond}
	// Use dynamic port to avoid collision during test
	srv := NewServer("127.0.0.1:0", mock, nil)
	srv.lastState = StatusPrinterReady

	if err := srv.Start(); err != nil {
		t.Fatalf("Failed to start ws server: %v", err)
	}
	defer srv.Stop(context.Background())

	wsAddr := srv.Addr()
	u := url.URL{Scheme: "ws", Host: wsAddr, Path: "/ws"}

	// Connect client
	dialer := websocket.Dialer{HandshakeTimeout: 3 * time.Second}
	conn, _, err := dialer.Dial(u.String(), nil)
	if err != nil {
		t.Fatalf("Failed to connect to ws server: %v", err)
	}
	defer conn.Close()

	// 1. Read initial status event
	var initialEvent StatusEvent
	if err := conn.ReadJSON(&initialEvent); err != nil {
		t.Fatalf("Failed to read initial status: %v", err)
	}
	if initialEvent.Status != StatusPrinterReady {
		t.Errorf("Expected initial status %s, got %s", StatusPrinterReady, initialEvent.Status)
	}

	// 2. Test status broadcast: PAPER_OUT
	srv.BroadcastStatus(StatusPaperOut, "Thermal roll empty")
	var statusEvent StatusEvent
	if err := conn.ReadJSON(&statusEvent); err != nil {
		t.Fatalf("Failed to read broadcast status: %v", err)
	}
	if statusEvent.Status != StatusPaperOut {
		t.Errorf("Expected broadcast status %s, got %s", StatusPaperOut, statusEvent.Status)
	}

	// 3. Test status broadcast: PRINTER_READY
	srv.BroadcastStatus(StatusPrinterReady, "Roll replaced, printer ready")
	if err := conn.ReadJSON(&statusEvent); err != nil {
		t.Fatalf("Failed to read broadcast status: %v", err)
	}
	if statusEvent.Status != StatusPrinterReady {
		t.Errorf("Expected broadcast status %s, got %s", StatusPrinterReady, statusEvent.Status)
	}

	// 4. Send PrintRequest payload over WebSocket
	if err := conn.WriteMessage(websocket.TextMessage, []byte(samplePrintPayload())); err != nil {
		t.Fatalf("Failed to send print payload: %v", err)
	}

	// 5. Read PrintResponse
	var printResp PrintResponse
	if err := conn.ReadJSON(&printResp); err != nil {
		t.Fatalf("Failed to read print response: %v", err)
	}

	if !printResp.Success {
		t.Fatalf("Expected print success, got failure: %s", printResp.Message)
	}
	if printResp.OrderID != "ord_12345678" {
		t.Errorf("Expected response OrderID ord_12345678, got %s", printResp.OrderID)
	}
	if len(mock.sentBytes) == 0 {
		t.Fatalf("Expected mock printer to receive raw ESC/POS bytes")
	}

	// 6. Verify mock printer received full paper cut
	cutBytes := []byte{0x1D, 0x56, 0x00}
	if !strings.Contains(string(mock.sentBytes), string(cutBytes)) {
		t.Errorf("Mock printer data does not contain GSFullCut")
	}
	if !strings.Contains(string(mock.sentBytes), string([]byte{0x1B, 0x70, 0x00, 0x19, 0xFA})) {
		t.Errorf("Cash checkout print is missing the cash-drawer pulse")
	}
}

func TestWebSocketServer_PingPong(t *testing.T) {
	srv := NewServer("127.0.0.1:0", &MockPrinter{}, nil)
	srv.lastState = StatusPrinterReady
	if err := srv.Start(); err != nil {
		t.Fatalf("Failed to start ws server: %v", err)
	}
	defer srv.Stop(context.Background())

	u := url.URL{Scheme: "ws", Host: srv.Addr(), Path: "/ws"}
	conn, _, err := websocket.DefaultDialer.Dial(u.String(), nil)
	if err != nil {
		t.Fatalf("Failed to dial: %v", err)
	}
	defer conn.Close()

	// Drain initial status
	var drain StatusEvent
	_ = conn.ReadJSON(&drain)

	// Send ping
	_ = conn.WriteJSON(map[string]string{"action": "ping"})

	var pongResp map[string]any
	if err := conn.ReadJSON(&pongResp); err != nil {
		t.Fatalf("Failed to read pong: %v", err)
	}
	if pongResp["event"] != "pong" {
		t.Errorf("Expected event pong, got %v", pongResp["event"])
	}
}

// TestWebSocketServer_CashUPICardDrawerBytes verifies actual ESC/POS output.
func TestWebSocketServer_CashUPICardDrawerBytes(t *testing.T) {
	tests := []struct {
		name        string
		paymentMode string
		drawerFlag  string
		wantDrawer  bool
	}{
		{
			name:        "CASH includes drawer pulse",
			paymentMode: "Cash",
			drawerFlag:  "true",
			wantDrawer:  true,
		},
		{
			name:        "UPI omits drawer pulse",
			paymentMode: "UPI",
			drawerFlag:  "false",
			wantDrawer:  false,
		},
		{
			name:        "CARD omits drawer pulse",
			paymentMode: "CARD",
			drawerFlag:  "false",
			wantDrawer:  false,
		},
	}

	drawerBytes := []byte{0x1B, 0x70, 0x00, 0x19, 0xFA}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			mock := &MockPrinter{latency: time.Millisecond}
			srv := NewServer("127.0.0.1:0", mock, nil)
			srv.lastState = StatusPrinterReady

			if err := srv.Start(); err != nil {
				t.Fatalf("Failed to start WebSocket server: %v", err)
			}
			defer srv.Stop(context.Background())

			u := url.URL{
				Scheme: "ws",
				Host:   srv.Addr(),
				Path:   "/ws",
			}

			conn, _, err := websocket.DefaultDialer.Dial(u.String(), nil)
			if err != nil {
				t.Fatalf("Failed to connect WebSocket client: %v", err)
			}
			defer conn.Close()

			var initialEvent map[string]any
			if err := conn.ReadJSON(&initialEvent); err != nil {
				t.Fatalf("Failed to read initial status: %v", err)
			}

			payload := samplePrintPayload()
			payload = strings.Replace(
				payload,
				`"paymentMode": "Cash"`,
				`"paymentMode": "`+tc.paymentMode+`"`,
				1,
			)
			payload = strings.Replace(
				payload,
				`"openCashDrawer": true`,
				`"openCashDrawer": `+tc.drawerFlag,
				1,
			)

			if err := conn.WriteMessage(
				websocket.TextMessage,
				[]byte(payload),
			); err != nil {
				t.Fatalf("Failed to send print payload: %v", err)
			}

			var response PrintResponse
			if err := conn.ReadJSON(&response); err != nil {
				t.Fatalf("Failed to read print response: %v", err)
			}

			if !response.Success {
				t.Fatalf("Print failed: %s", response.Message)
			}

			gotDrawer := strings.Contains(
				string(mock.sentBytes),
				string(drawerBytes),
			)

			if gotDrawer != tc.wantDrawer {
				t.Errorf(
					"Drawer pulse present = %t, want %t",
					gotDrawer,
					tc.wantDrawer,
				)
			}
		})
	}
}

func TestIsAllowedWSOrigin(t *testing.T) {
	tests := []struct {
		name   string
		origin string
		want   bool
	}{
		{name: "empty origin (native/non-browser)", origin: "", want: true},
		{name: "localhost vite dev", origin: "http://localhost:5173", want: true},
		{name: "localhost vite preview", origin: "http://localhost:4173", want: true},
		{name: "localhost customer preview", origin: "http://localhost:4174", want: true},
		{name: "127.0.0.1 loopback", origin: "http://127.0.0.1:5173", want: true},
		{name: "ipv6 loopback", origin: "http://[::1]:5173", want: true},
		{name: "tauri scheme", origin: "tauri://localhost", want: true},
		{name: "tauri.localhost https", origin: "https://tauri.localhost", want: true},
		{name: "production order portal", origin: "https://order.neljatech.in", want: true},
		{name: "production pos portal", origin: "https://pos.neljatech.in", want: true},
		{name: "production waiter portal", origin: "https://waiter.neljatech.in", want: true},
		{name: "production kitchen portal", origin: "https://kitchen.neljatech.in", want: true},
		{name: "production admin portal", origin: "https://admin.neljatech.in", want: true},
		{name: "production subdomain spoof rejected", origin: "https://order.neljatech.in.evil.com", want: false},
		{name: "external domain rejected", origin: "https://evil.com", want: false},
		{name: "lan ip rejected", origin: "http://192.168.1.50:5173", want: false},
		{name: "subdomain spoofing rejected", origin: "http://localhost.evil.com", want: false},
		{name: "malformed origin rejected", origin: "://bad-url", want: false},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/ws", nil)
			if tc.origin != "" {
				req.Header.Set("Origin", tc.origin)
			}
			if got := isAllowedWSOrigin(req); got != tc.want {
				t.Errorf("isAllowedWSOrigin(%q) = %t, want %t", tc.origin, got, tc.want)
			}
		})
	}
}

func TestWebSocketServer_TableQRPrint(t *testing.T) {
	mock := &MockPrinter{latency: 3 * time.Millisecond}
	srv := NewServer("127.0.0.1:0", mock, nil)
	srv.lastState = StatusPrinterReady
	if err := srv.Start(); err != nil {
		t.Fatalf("failed to start ws server: %v", err)
	}
	defer srv.Stop(context.Background())

	u := url.URL{Scheme: "ws", Host: srv.Addr(), Path: "/ws"}
	conn, _, err := websocket.DefaultDialer.Dial(u.String(), nil)
	if err != nil {
		t.Fatalf("failed to dial WS server: %v", err)
	}
	defer conn.Close()

	// Drain initial status event
	var initEvt StatusEvent
	if err := conn.ReadJSON(&initEvt); err != nil {
		t.Fatalf("failed to read initial status event: %v", err)
	}

	payload := `{
		"action": "table_qr",
		"scheme": "http",
		"host": "localhost:4174",
		"hotelCode": "a0000000-0000-0000-0000-000000000001",
		"tableCode": "T04",
		"qrToken": "tok-t04",
		"hotelName": "GRAND HORIZON"
	}`
	if err := conn.WriteMessage(websocket.TextMessage, []byte(payload)); err != nil {
		t.Fatalf("failed to send table_qr payload: %v", err)
	}

	var resp PrintResponse
	if err := conn.ReadJSON(&resp); err != nil {
		t.Fatalf("failed to read table_qr response: %v", err)
	}
	if !resp.Success || resp.OrderID != "T04" || resp.Status != StatusPrinterReady {
		t.Fatalf("unexpected table_qr response: %+v", resp)
	}
	if !strings.Contains(string(mock.sentBytes), "http://localhost:4174/h/a0000000-0000-0000-0000-000000000001/t/T04?qr_token=tok-t04") {
		t.Errorf("printer bytes missing expected Table QR URL")
	}
}
