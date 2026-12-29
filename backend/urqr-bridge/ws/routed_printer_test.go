package ws

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"
)

const routedTestConfig = `[
  {"tenantId":"hotel-a","printerId":"printer-a","stationId":"tandoor","documentType":"kot","host":"127.0.0.1","port":19101},
  {"tenantId":"hotel-a","printerId":"printer-b","stationId":"beverage","documentType":"kot","host":"127.0.0.1","port":19102}
]`

type routedTestConnection struct {
	write func([]byte) (int, time.Duration, error)
}

func (p routedTestConnection) Write(b []byte) (int, time.Duration, error) {
	return p.write(b)
}
func (p routedTestConnection) Close() error { return nil }

func routedTestRequest(job, printerID, station, item string) *PrintRequest {
	return &PrintRequest{
		OrderID: "order-101", TenantID: "hotel-a", Action: "print",
		PrintJobID: job, PrinterID: printerID, StationID: station, DocumentType: "kot",
		Items: []PrintOrderItem{{Name: item, Quantity: 1}},
	}
}

func testRouter(t *testing.T) *routedPrinterService {
	t.Helper()
	r, err := newRoutedPrinterService(routedTestConfig, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func TestRoutedPrinterServiceSeparateDestinations(t *testing.T) {
	r := testRouter(t)
	writes := map[int][]string{}
	r.dial = func(_ string, port int) (routedPrinterConnection, error) {
		return routedTestConnection{write: func(data []byte) (int, time.Duration, error) {
			writes[port] = append(writes[port], string(data))
			return len(data), 0, nil
		}}, nil
	}
	a := routedTestRequest("kot-a", "printer-a", "tandoor", "Paneer Tikka")
	b := routedTestRequest("kot-b", "printer-b", "beverage", "Lime Soda")
	if !r.submit(a).Queued || !r.submit(b).Queued {
		t.Fatal("expected durable jobs")
	}
	if err := r.drain(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(writes[19101]) != 1 || len(writes[19102]) != 1 {
		t.Fatal("wrong number of jobs")
	}
	if !strings.Contains(writes[19101][0], "Paneer Tikka") ||
		strings.Contains(writes[19101][0], "Lime Soda") ||
		!strings.Contains(writes[19102][0], "Lime Soda") {
		t.Fatal("incorrect station payload")
	}
	if !r.submit(a).Success || !r.submit(b).Success {
		t.Fatal("completed logical jobs should be recognized")
	}
	if err := r.drain(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(writes[19101]) != 1 || len(writes[19102]) != 1 {
		t.Fatal("completed job replayed")
	}
}

func TestRoutedPrinterServicePartialFailure(t *testing.T) {
	r := testRouter(t)
	offline := true
	writes := map[int]int{}
	r.dial = func(_ string, port int) (routedPrinterConnection, error) {
		if offline && port == 19101 {
			return nil, errors.New("unreachable")
		}
		return routedTestConnection{write: func(data []byte) (int, time.Duration, error) {
			writes[port]++
			return len(data), 0, nil
		}}, nil
	}
	a := routedTestRequest("kot-a", "printer-a", "tandoor", "Paneer")
	b := routedTestRequest("kot-b", "printer-b", "beverage", "Soda")
	if !r.submit(a).Queued || !r.submit(b).Queued {
		t.Fatal("expected queued jobs")
	}
	if err := r.drain(context.Background()); err != nil {
		t.Fatal(err)
	}
	if writes[19101] != 0 || writes[19102] != 1 {
		t.Fatal("offline destination blocked healthy destination")
	}
	offline = false
	if err := r.drain(context.Background()); err != nil {
		t.Fatal(err)
	}
	if writes[19101] != 1 || writes[19102] != 1 {
		t.Fatal("wrong recovery delivery")
	}
}

func TestRoutedPrinterServiceUncertainWriteNotReplayed(t *testing.T) {
	r := testRouter(t)
	writes := 0
	r.dial = func(_ string, _ int) (routedPrinterConnection, error) {
		return routedTestConnection{write: func(data []byte) (int, time.Duration, error) {
			writes++
			return len(data) / 2, 0, errors.New("interrupted write")
		}}, nil
	}
	a := routedTestRequest("kot-a", "printer-a", "tandoor", "Paneer")
	if !r.submit(a).Queued {
		t.Fatal("expected queued job")
	}
	if err := r.drain(context.Background()); err != nil {
		t.Fatal(err)
	}
	if r.submit(a).Status != "ROUTED_UNKNOWN" {
		t.Fatal("uncertain delivery not exposed")
	}
	if err := r.drain(context.Background()); err != nil {
		t.Fatal(err)
	}
	if writes != 1 {
		t.Fatal("uncertain delivery was replayed")
	}
}

func TestRoutedPrinterServiceWrongTenantAndStation(t *testing.T) {
	r := testRouter(t)
	a := routedTestRequest("kot-a", "printer-a", "tandoor", "Paneer")
	a.TenantID = "hotel-b"
	if resp := r.submit(a); resp.Queued || resp.Success {
		t.Fatal("wrong tenant accepted")
	}
	a.TenantID = "hotel-a"
	a.StationID = "beverage"
	if resp := r.submit(a); resp.Queued || resp.Success {
		t.Fatal("wrong station accepted")
	}
	if count, err := r.spool.Count(); err != nil || count != 0 {
		t.Fatalf("unexpected queue count: %d, %v", count, err)
	}
}

func TestRoutedPrinterServiceChangedRouteBlocked(t *testing.T) {
	dir := t.TempDir()
	r, err := newRoutedPrinterService(routedTestConfig, dir)
	if err != nil {
		t.Fatal(err)
	}
	a := routedTestRequest("kot-a", "printer-a", "tandoor", "Paneer")
	if !r.submit(a).Queued {
		t.Fatal("expected queued job")
	}
	changed := strings.Replace(routedTestConfig, "19101", "19103", 1)
	restarted, err := newRoutedPrinterService(changed, dir)
	if err != nil {
		t.Fatal(err)
	}
	restarted.dial = func(_ string, _ int) (routedPrinterConnection, error) {
		t.Fatal("job sent to changed destination")
		return nil, errors.New("unexpected dial")
	}
	if err := restarted.drain(context.Background()); err != nil {
		t.Fatal(err)
	}
}
