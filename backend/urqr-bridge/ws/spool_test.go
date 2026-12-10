package ws

import (
	"context"
	"net/url"
	"os"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func TestDurablePrintSpoolSurvivesRestartAndDeduplicatesPendingOrder(t *testing.T) {
	dir := t.TempDir()
	spool, err := NewDurablePrintSpool(dir)
	if err != nil {
		t.Fatal(err)
	}
	first, err := spool.Enqueue("order-123", []byte{0x1b, 0x40, 0x1d, 0x56})
	if err != nil {
		t.Fatal(err)
	}
	duplicate, err := spool.Enqueue("order-123", []byte{0x1b, 0x40, 0x1d, 0x56})
	if err != nil {
		t.Fatal(err)
	}
	if duplicate.ID != first.ID {
		t.Fatalf("duplicate retry received spool ID %q, want %q", duplicate.ID, first.ID)
	}

	restarted, err := NewDurablePrintSpool(dir)
	if err != nil {
		t.Fatal(err)
	}
	job, err := restarted.Next()
	if err != nil || job == nil {
		t.Fatalf("expected pending job after restart, job=%v err=%v", job, err)
	}
	if job.ID != first.ID || len(job.Data) != 4 {
		t.Fatalf("restored job mismatch: %+v", job)
	}
	count, err := restarted.Count()
	if err != nil || count != 1 {
		t.Fatalf("pending job count = %d, err=%v; want 1", count, err)
	}
	if err := restarted.Remove(job.ID); err != nil {
		t.Fatal(err)
	}
	if count, _ = restarted.Count(); count != 0 {
		t.Fatalf("pending job count after delivery = %d, want 0", count)
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 0 {
		t.Fatalf("spool directory should be empty after delivery: %v", entries)
	}
}

func TestDurablePrintSpoolFlushesQueuedReceiptWhenPrinterReturns(t *testing.T) {
	spool, err := NewDurablePrintSpool(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	srv := NewServerWithSpool("127.0.0.1:0", nil, nil, spool)
	if err := srv.Start(); err != nil {
		t.Fatal(err)
	}
	defer srv.Stop(context.Background())

	u := url.URL{Scheme: "ws", Host: srv.Addr(), Path: "/ws"}
	conn, _, err := websocket.DefaultDialer.Dial(u.String(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	var initial StatusEvent
	if err := conn.ReadJSON(&initial); err != nil {
		t.Fatal(err)
	}
	if err := conn.WriteMessage(websocket.TextMessage, []byte(samplePrintPayload())); err != nil {
		t.Fatal(err)
	}
	var response PrintResponse
	if err := conn.ReadJSON(&response); err != nil {
		t.Fatal(err)
	}
	if response.Success || !response.Queued || response.QueueID == "" || response.Status != StatusPrinterOffline {
		t.Fatalf("offline print response should report durable queueing: %+v", response)
	}

	mock := &MockPrinter{}
	srv.SetPrinter(mock)
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		count, countErr := spool.Count()
		if countErr != nil {
			t.Fatal(countErr)
		}
		if count == 0 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	count, err := spool.Count()
	if err != nil || count != 0 {
		t.Fatalf("queued receipt was not delivered after reconnect; count=%d err=%v", count, err)
	}
	if len(mock.sentBytes) == 0 {
		t.Fatal("recovered printer did not receive queued receipt bytes")
	}
}
