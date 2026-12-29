// Package ws — contract.go
// Defines the JSON contract for print requests, print responses,
// and real-time hardware status events between Tauri v2 and Go URQR-Bridge.
//
// Pure Go, CGO_ENABLED=0 compatible.
package ws

import (
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/nelja/urqr-bridge/printer"
)

// Hardware status event constants.
const (
	StatusPrinterReady   = "PRINTER_READY"
	StatusPaperOut       = "PAPER_OUT"
	StatusPrinterOffline = "PRINTER_OFFLINE"
	StatusPrinting       = "PRINTING"
	StatusPrintError     = "PRINT_ERROR"
)

// PrintOrderItem represents an item in the JSON print payload.
type PrintOrderItem struct {
	Modifiers  []string `json:"modifiers,omitempty"`
	Notes      string   `json:"notes,omitempty"`
	ID         string   `json:"id,omitempty"`
	Name       string   `json:"name"`
	Quantity   int      `json:"quantity"`
	UnitPrice  float64  `json:"unitPrice"`
	TotalPrice float64  `json:"totalPrice"`
	TaxRate    float64  `json:"taxRate,omitempty"`
	Category   string   `json:"category,omitempty"`
}

// TaxBreakdown represents the itemized GST taxes in the JSON payload.
type TaxBreakdown struct {
	CGST     float64 `json:"cgst"`
	CGSTRate float64 `json:"cgstRate,omitempty"`
	SGST     float64 `json:"sgst"`
	SGSTRate float64 `json:"sgstRate,omitempty"`
	VAT      float64 `json:"vat,omitempty"`
	VATRate  float64 `json:"vatRate,omitempty"`
	TotalTax float64 `json:"totalTax"`
}

// PrintOrderTotals represents the bill calculations in the JSON payload.
type PrintOrderTotals struct {
	Subtotal   float64 `json:"subtotal"`
	Discount   float64 `json:"discount,omitempty"`
	Tax        float64 `json:"tax"`
	GrandTotal float64 `json:"grandTotal"`
}

// StoreDetails represents store branding in the JSON payload.
type StoreDetails struct {
	Name    string `json:"name"`
	Branch  string `json:"branch,omitempty"`
	Address string `json:"address,omitempty"`
	GSTIN   string `json:"gstin,omitempty"`
	Phone   string `json:"phone,omitempty"`
}

// PrintRequest is the core contract emitted by Tauri v2 / POS frontend.
// Mandate: {orderId, tenantId, items, taxes, totals}
type PrintRequest struct {
	PrintJobID     string           `json:"printJobId,omitempty"`
	PrinterID      string           `json:"printerId,omitempty"`
	StationID      string           `json:"stationId,omitempty"`
	DocumentType   string           `json:"documentType,omitempty"`
	Action         string           `json:"action,omitempty"` // "print", "reprint", "ping"
	OrderID        string           `json:"orderId"`
	TenantID       string           `json:"tenantId"`
	BillNumber     string           `json:"billNumber,omitempty"`
	TableNumber    string           `json:"tableNumber,omitempty"`
	ServerName     string           `json:"serverName,omitempty"`
	PaymentMode    string           `json:"paymentMode,omitempty"`
	OpenCashDrawer bool             `json:"openCashDrawer"`
	TransactionID  string           `json:"transactionId,omitempty"`
	Timestamp      string           `json:"timestamp,omitempty"`
	Notes          string           `json:"notes,omitempty"`
	Store          StoreDetails     `json:"store,omitempty"`
	Items          []PrintOrderItem `json:"items"`
	Taxes          TaxBreakdown     `json:"taxes"`
	Totals         PrintOrderTotals `json:"totals"`
	RollWidth      int              `json:"rollWidth,omitempty"` // 58 or 80 (default: 80)
}

// Validate checks that required fields exist.
func (r *PrintRequest) Validate() error {
	if r.HasRouting() {
		if err := r.ValidateRouting(); err != nil {
			return err
		}
	}
	if r.OrderID == "" {
		return errors.New("missing orderId in print request")
	}
	if r.TenantID == "" {
		return errors.New("missing tenantId in print request")
	}
	if len(r.Items) == 0 {
		return errors.New("cannot print empty order items")
	}
	for i, it := range r.Items {
		if it.Quantity <= 0 {
			return fmt.Errorf("item %d has invalid quantity %d", i, it.Quantity)
		}
		if it.UnitPrice < 0 || it.TotalPrice < 0 {
			return fmt.Errorf("item %d has negative price", i)
		}
	}
	if r.Totals.GrandTotal < 0 {
		return errors.New("negative grand total in print request")
	}
	return nil
}

// ToReceiptData converts the JSON PrintRequest into the printer package's ReceiptData.
func (r *PrintRequest) ToReceiptData() printer.ReceiptData {
	roll := printer.RollWidth80mm
	if r.RollWidth == 58 {
		roll = printer.RollWidth58mm
	}

	items := make([]printer.ReceiptItem, len(r.Items))
	for i, it := range r.Items {
		total := it.TotalPrice
		if total == 0 && it.Quantity > 0 {
			total = it.UnitPrice * float64(it.Quantity)
		}
		items[i] = printer.ReceiptItem{
			Name:       it.Name,
			Quantity:   it.Quantity,
			UnitPrice:  it.UnitPrice,
			TotalPrice: total,
			TaxRate:    it.TaxRate,
		}
	}

	cgstRate := r.Taxes.CGSTRate
	sgstRate := r.Taxes.SGSTRate

	return printer.ReceiptData{
		Store: printer.ReceiptStore{
			Name:    r.Store.Name,
			Branch:  r.Store.Branch,
			Address: r.Store.Address,
			GSTIN:   r.Store.GSTIN,
			Phone:   r.Store.Phone,
		},
		Order: printer.ReceiptOrder{
			OrderID:       r.OrderID,
			BillNumber:    r.BillNumber,
			TableNumber:   r.TableNumber,
			ServerName:    r.ServerName,
			PaymentMode:   r.PaymentMode,
			TransactionID: r.TransactionID,
			Timestamp:     r.Timestamp,
			Notes:         r.Notes,
		},
		Items: items,
		Taxes: printer.ReceiptTaxes{
			CGST:     r.Taxes.CGST,
			CGSTRate: cgstRate,
			SGST:     r.Taxes.SGST,
			SGSTRate: sgstRate,
			VAT:      r.Taxes.VAT,
			VATRate:  r.Taxes.VATRate,
			TotalTax: r.Taxes.TotalTax,
		},
		Totals: printer.ReceiptTotals{
			Subtotal:   r.Totals.Subtotal,
			Discount:   r.Totals.Discount,
			Tax:        r.Totals.Tax,
			GrandTotal: r.Totals.GrandTotal,
		},
		RollWidth: roll,
	}
}

// PrintResponse is sent back to WebSocket clients following a print command.
type PrintResponse struct {
	PrintJobID string `json:"printJobId,omitempty"`
	PrinterID  string `json:"printerId,omitempty"`
	Success    bool   `json:"success"`
	OrderID    string `json:"orderId,omitempty"`
	Status     string `json:"status"` // e.g. "PRINTER_READY", "PRINTED", "ERROR"
	Message    string `json:"message,omitempty"`
	LatencyMs  int64  `json:"latencyMs,omitempty"`
	Queued     bool   `json:"queued,omitempty"`
	QueueID    string `json:"queueId,omitempty"`
}

// StatusEvent is broadcast to all connected WebSocket clients when printer state changes.
type StatusEvent struct {
	Event       string `json:"event"`  // "printer_status"
	Status      string `json:"status"` // "PRINTER_READY", "PAPER_OUT", "PRINTER_OFFLINE"
	Message     string `json:"message,omitempty"`
	Timestamp   int64  `json:"timestamp"`
	PendingJobs int    `json:"pendingJobs,omitempty"`
}

// NewStatusEvent constructs a StatusEvent with current unix timestamp.
func NewStatusEvent(status, message string) StatusEvent {
	return StatusEvent{
		Event:     "printer_status",
		Status:    status,
		Message:   message,
		Timestamp: time.Now().UnixMilli(),
	}
}

// DeserializePrintRequest parses raw JSON bytes into a validated PrintRequest.
func DeserializePrintRequest(data []byte) (*PrintRequest, error) {
	var req PrintRequest
	if err := json.Unmarshal(data, &req); err != nil {
		return nil, err
	}
	if err := req.Validate(); err != nil {
		return nil, err
	}
	return &req, nil
}

// TableQRPrintRequest is the WebSocket JSON payload for printing a physical table QR sticker.
type TableQRPrintRequest struct {
	Action string `json:"action"` // "table_qr"
	printer.TableQRStickerData
}

// DeserializeTableQRRequest parses raw JSON bytes into a validated TableQRPrintRequest.
func DeserializeTableQRRequest(data []byte) (*TableQRPrintRequest, error) {
	var req TableQRPrintRequest
	if err := json.Unmarshal(data, &req); err != nil {
		return nil, err
	}
	if req.HotelName == "" {
		return nil, errors.New("missing hotelName in table_qr request")
	}
	if _, err := printer.BuildTableQRURLWithOptions(req.Scheme, req.Host, req.HotelCode, req.TableCode, req.QRToken); err != nil {
		return nil, err
	}
	return &req, nil
}

// HasRouting distinguishes explicit routing from the existing receipt flow.
func (r *PrintRequest) HasRouting() bool {
	return r.PrintJobID != "" || r.PrinterID != "" ||
		r.StationID != "" || r.DocumentType != ""
}

func validRoutingID(value string) bool {
	if len(value) == 0 || len(value) > 128 {
		return false
	}

	for _, c := range value {
		if !((c >= 'a' && c <= 'z') ||
			(c >= 'A' && c <= 'Z') ||
			(c >= '0' && c <= '9') ||
			c == '-' || c == '_' || c == '.' || c == ':') {
			return false
		}
	}

	return true
}

// ValidateRouting checks the explicit routing contract.
func (r *PrintRequest) ValidateRouting() error {
	if !validRoutingID(r.PrintJobID) || !validRoutingID(r.PrinterID) {
		return errors.New("valid printJobId and printerId required")
	}

	switch r.DocumentType {
	case "kot":
		if !validRoutingID(r.StationID) {
			return errors.New("stationId required for KOT")
		}
		if r.OpenCashDrawer {
			return errors.New("KOT cannot open cash drawer")
		}
	case "receipt":
		if r.StationID != "" && !validRoutingID(r.StationID) {
			return errors.New("invalid stationId")
		}
	default:
		return errors.New("unsupported documentType")
	}

	return nil
}

// ToKOTBytes produces a kitchen ticket without receipt totals or cash drawer commands.
func (r *PrintRequest) ToKOTBytes() ([]byte, error) {
	if err := r.Validate(); err != nil {
		return nil, err
	}

	if r.DocumentType != "kot" {
		return nil, errors.New("request is not a KOT")
	}

	width := 48
	if r.RollWidth == 58 {
		width = 32
	}

	b := printer.NewBuilder()
	b.Bold(true).Println("KITCHEN ORDER TICKET").Bold(false)
	b.Println("Order: " + r.OrderID)
	b.Println("Station: " + r.StationID)

	if r.TableNumber != "" {
		b.Println("Table: " + r.TableNumber)
	}

	if r.Action == "reprint" {
		b.Println("REPRINT")
	}

	for _, item := range r.Items {
		b.Bold(true)
		for _, line := range printer.WrapText(
			fmt.Sprintf("%d x %s", item.Quantity, item.Name), width,
		) {
			b.Println(line)
		}
		b.Bold(false)

		for _, modifier := range item.Modifiers {
			for _, line := range printer.WrapText("  + "+modifier, width) {
				b.Println(line)
			}
		}

		if item.Notes != "" {
			for _, line := range printer.WrapText("Note: "+item.Notes, width) {
				b.Println(line)
			}
		}
	}

	if r.Notes != "" {
		for _, line := range printer.WrapText("Order note: "+r.Notes, width) {
			b.Println(line)
		}
	}

	b.LineFeed(3).Cut()
	return b.Bytes(), nil
}
