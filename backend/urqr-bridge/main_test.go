package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/nelja/urqr-bridge/ws"
)

func TestHealthHandler(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/health", nil)
	rec := httptest.NewRecorder()

	healthHandler(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d", http.StatusOK, rec.Code)
	}
	if !strings.Contains(rec.Body.String(), `"status":"UP"`) {
		t.Fatalf("unexpected health body: %s", rec.Body.String())
	}
}

func TestReadyHandler(t *testing.T) {
	rec := httptest.NewRecorder()
	server := ws.NewServer("127.0.0.1:0", nil, nil)

	readyHandler(rec, server)

	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected status %d while printer is offline, got %d", http.StatusServiceUnavailable, rec.Code)
	}
	if !strings.Contains(rec.Body.String(), `"status":"DEGRADED"`) {
		t.Fatalf("unexpected ready body: %s", rec.Body.String())
	}
}

func TestReadyHandlerReportsReadyWithPrinter(t *testing.T) {
	rec := httptest.NewRecorder()
	server := ws.NewServer("127.0.0.1:0", readinessPrinter{}, nil)
	readyHandler(rec, server)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"status":"READY"`) {
		t.Fatalf("unexpected ready response: status=%d body=%s", rec.Code, rec.Body.String())
	}
}

type readinessPrinter struct{}

func (readinessPrinter) Send([]byte) (time.Duration, error) { return 0, nil }
func (readinessPrinter) Addr() string                       { return "mock:9100" }
func (readinessPrinter) Close() error                       { return nil }
