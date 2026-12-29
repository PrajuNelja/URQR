package ws

import (
	"context"
	"encoding/json"
	"io"
	"log"
	"net"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"github.com/nelja/urqr-bridge/printer"
)

func TestRoutedPrinterWebSocketTCPIntegration(t *testing.T) {
	listen := func() *net.TCPListener {
		t.Helper()
		l, err := net.ListenTCP("tcp4", &net.TCPAddr{
			IP: net.ParseIP("127.0.0.1"),
		})
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = l.Close() })
		return l
	}

	kitchen := listen()
	beverage := listen()
	counter := listen()

	counterPrinter, err := printer.NewTCPPrinter(
		"127.0.0.1",
		counter.Addr().(*net.TCPAddr).Port,
	)
	if err != nil {
		t.Fatal(err)
	}
	defer counterPrinter.Close()

	spool, err := NewDurablePrintSpool(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}

	server := NewServerWithSpool(
		"127.0.0.1:0",
		counterPrinter,
		log.New(io.Discard, "", 0),
		spool,
	)

	config, err := json.Marshal([]routedPrinterConfig{
		{
			TenantID:     "hotel-a",
			PrinterID:    "printer-a",
			StationID:    "GRILL",
			DocumentType: "kot",
			Host:         "127.0.0.1",
			Port:         kitchen.Addr().(*net.TCPAddr).Port,
		},
		{
			TenantID:     "hotel-a",
			PrinterID:    "printer-b",
			StationID:    "BEVERAGES",
			DocumentType: "kot",
			Host:         "127.0.0.1",
			Port:         beverage.Addr().(*net.TCPAddr).Port,
		},
	})
	if err != nil {
		t.Fatal(err)
	}

	if err := server.ConfigureRoutedPrinters(string(config)); err != nil {
		t.Fatal(err)
	}

	if err := server.Start(); err != nil {
		t.Fatal(err)
	}

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})

	go func() {
		defer close(done)
		server.RunRoutedSpool(ctx)
	}()

	t.Cleanup(func() {
		cancel()

		select {
		case <-done:
		case <-time.After(10 * time.Second):
			t.Error("routed worker did not stop")
		}

		stopCtx, stopCancel := context.WithTimeout(
			context.Background(), 5*time.Second,
		)
		defer stopCancel()

		if err := server.Stop(stopCtx); err != nil {
			t.Error(err)
		}
	})

	conn, _, err := websocket.DefaultDialer.Dial(
		"ws://"+server.Addr()+"/ws", nil,
	)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()

	send := func(req *PrintRequest) PrintResponse {
		t.Helper()

		if err := conn.WriteJSON(req); err != nil {
			t.Fatal(err)
		}

		_ = conn.SetReadDeadline(
			time.Now().Add(10 * time.Second),
		)

		for {
			var response PrintResponse

			if err := conn.ReadJSON(&response); err != nil {
				t.Fatal(err)
			}

			if response.PrintJobID == req.PrintJobID && response.OrderID == req.OrderID {
				return response
			}
		}
	}

	read := func(listener *net.TCPListener) string {
		t.Helper()

		_ = listener.SetDeadline(
			time.Now().Add(10 * time.Second),
		)

		printerConn, err := listener.AcceptTCP()
		if err != nil {
			t.Fatal(err)
		}
		defer printerConn.Close()

		_ = printerConn.SetReadDeadline(
			time.Now().Add(10 * time.Second),
		)

		data, err := io.ReadAll(printerConn)
		if err != nil {
			t.Fatal(err)
		}

		return string(data)
	}

	a := routedTestRequest(
		"kot-integration-a", "printer-a",
		"GRILL", "Paneer Tikka",
	)

	b := routedTestRequest(
		"kot-integration-b", "printer-b",
		"BEVERAGES", "Lime Soda",
	)

	if response := send(a); !response.Queued {
		t.Fatalf("kitchen job not queued: %+v", response)
	}

	if response := send(b); !response.Queued {
		t.Fatalf("beverage job not queued: %+v", response)
	}

	kitchenData := read(kitchen)
	beverageData := read(beverage)

	if !strings.Contains(kitchenData, "Paneer Tikka") ||
		strings.Contains(kitchenData, "Lime Soda") {
		t.Fatal("incorrect kitchen printer payload")
	}

	if !strings.Contains(beverageData, "Lime Soda") ||
		strings.Contains(beverageData, "Paneer Tikka") {
		t.Fatal("incorrect beverage printer payload")
	}

	if response := send(a); !response.Success ||
		response.Status != "ROUTED_SENT" {
		t.Fatalf("completed job not recognized: %+v", response)
	}

	receipt := &PrintRequest{
		Action:         "print",
		OrderID:        a.OrderID,
		TenantID:       "hotel-a",
		BillNumber:     "QA-101",
		PaymentMode:    "CASH",
		OpenCashDrawer: true,
		Items: []PrintOrderItem{
			{Name: "Paneer Tikka", Quantity: 1, UnitPrice: 100, TotalPrice: 100},
			{Name: "Lime Soda", Quantity: 1, UnitPrice: 50, TotalPrice: 50},
		},
		Totals: PrintOrderTotals{
			Subtotal:   150,
			GrandTotal: 150,
		},
	}

	if response := send(receipt); !response.Success {
		t.Fatalf("legacy counter receipt failed: %+v", response)
	}

	_ = counter.SetDeadline(time.Now().Add(10 * time.Second))
	counterConn, err := counter.AcceptTCP()
	if err != nil {
		t.Fatal(err)
	}
	defer counterConn.Close()

	_ = counterConn.SetReadDeadline(time.Now().Add(10 * time.Second))

	var bill strings.Builder
	buffer := make([]byte, 4096)

	for {
		n, readErr := counterConn.Read(buffer)
		if n > 0 {
			bill.Write(buffer[:n])
		}

		if strings.Contains(bill.String(), string(printer.GSFullCut())) &&
			strings.Contains(bill.String(), string(printer.ESCCashDrawerPulse())) {
			break
		}

		if readErr != nil {
			t.Fatal(readErr)
		}
	}

	if !strings.Contains(bill.String(), "Paneer Tikka") ||
		!strings.Contains(bill.String(), "Lime Soda") {
		t.Fatal("counter receipt did not contain both order items")
	}

	if strings.Contains(kitchenData, string(printer.ESCCashDrawerPulse())) ||
		strings.Contains(beverageData, string(printer.ESCCashDrawerPulse())) {
		t.Fatal("KOT incorrectly triggered a cash drawer")
	}

	t.Log("PASS: Complete bill routed to counter printer")
	t.Log("PASS: Cash drawer isolated from KOT printers")

	wrong := routedTestRequest(
		"wrong-station-job", "printer-a",
		"BEVERAGES", "Wrong Item",
	)

	if response := send(wrong); response.Success ||
		response.Queued {
		t.Fatal("incorrect station destination accepted")
	}

	_ = kitchen.SetDeadline(
		time.Now().Add(500 * time.Millisecond),
	)

	extra, err := kitchen.AcceptTCP()
	if err == nil {
		_ = extra.Close()
		t.Fatal("unexpected duplicate printer connection")
	}

	if netErr, ok := err.(net.Error); !ok || !netErr.Timeout() {
		t.Fatalf("unexpected listener error: %v", err)
	}

	t.Log("PASS: Kitchen received only kitchen items")
	t.Log("PASS: Beverage printer received only beverage items")
	t.Log("PASS: Completed print job recognized")
	t.Log("PASS: Incorrect station rejected")
	t.Log("PASS: No immediate duplicate dispatch")
}
