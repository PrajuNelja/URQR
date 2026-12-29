package ws

import (
	"bytes"
	"testing"

	"github.com/nelja/urqr-bridge/printer"
)

func sampleRoutedKOT() PrintRequest {
	return PrintRequest{
		OrderID:      "order-101",
		TenantID:     "hotel-a",
		PrintJobID:   "kot-101-tandoor",
		PrinterID:    "printer-a",
		StationID:    "tandoor",
		DocumentType: "kot",
		Items: []PrintOrderItem{
			{
				Name:      "Paneer Tikka",
				Quantity:  2,
				Modifiers: []string{"Extra spicy"},
				Notes:     "No onion",
			},
		},
	}
}

func TestRoutingContractValidKOT(t *testing.T) {
	req := sampleRoutedKOT()
	if err := req.Validate(); err != nil {
		t.Fatal(err)
	}
}

func TestRoutingContractRejectsMissingDestination(t *testing.T) {
	req := sampleRoutedKOT()
	req.PrinterID = ""
	if req.Validate() == nil {
		t.Fatal("missing printer was accepted")
	}
}

func TestRoutingContractRejectsCashDrawer(t *testing.T) {
	req := sampleRoutedKOT()
	req.OpenCashDrawer = true
	if req.Validate() == nil {
		t.Fatal("KOT cash drawer request was accepted")
	}
}

func TestRoutingContractKOTFormatting(t *testing.T) {
	req := sampleRoutedKOT()
	data, err := req.ToKOTBytes()
	if err != nil {
		t.Fatal(err)
	}

	for _, expected := range []string{
		"KITCHEN ORDER TICKET",
		"Paneer Tikka",
		"Extra spicy",
		"No onion",
	} {
		if !bytes.Contains(data, []byte(expected)) {
			t.Fatalf("missing KOT text: %s", expected)
		}
	}

	if bytes.Contains(data, printer.ESCCashDrawerPulse()) {
		t.Fatal("KOT contains cash drawer command")
	}

	if !bytes.Contains(data, printer.GSFullCut()) {
		t.Fatal("KOT missing cut command")
	}
}

func TestRoutingContractLegacyReceipt(t *testing.T) {
	req := PrintRequest{
		OrderID:  "legacy-order",
		TenantID: "hotel-a",
		Items:    []PrintOrderItem{{Name: "Tea", Quantity: 1}},
	}

	if req.HasRouting() {
		t.Fatal("legacy receipt treated as routed request")
	}

	if err := req.Validate(); err != nil {
		t.Fatal(err)
	}
}
