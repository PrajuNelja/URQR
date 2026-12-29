package ws

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/nelja/urqr-bridge/printer"
)

// Routed jobs use explicit, operator-configured destinations. The legacy
// receipt dispatcher and its spool are deliberately not used.
type routedPrinterConfig struct {
	TenantID     string `json:"tenantId"`
	PrinterID    string `json:"printerId"`
	StationID    string `json:"stationId,omitempty"`
	DocumentType string `json:"documentType"`
	Host         string `json:"host"`
	Port         int    `json:"port"`
}

type routedPrinterConnection interface {
	Write([]byte) (int, time.Duration, error)
	Close() error
}

type routedPrinterService struct {
	tenant string
	routes map[string]routedPrinterConfig
	spool  *DurablePrintSpool
	mu     sync.Mutex
	wake   chan struct{}
	dial   func(string, int) (routedPrinterConnection, error)
}

func newRoutedPrinterService(raw, directory string) (*routedPrinterService, error) {
	var configs []routedPrinterConfig
	if err := json.Unmarshal([]byte(raw), &configs); err != nil {
		return nil, fmt.Errorf("invalid routed printer configuration: %w", err)
	}
	if len(configs) == 0 || len(configs) > 32 {
		return nil, errors.New("configure between 1 and 32 routed printers")
	}
	r := &routedPrinterService{
		routes: make(map[string]routedPrinterConfig),
		wake:   make(chan struct{}, 1),
		dial: func(host string, port int) (routedPrinterConnection, error) {
			return printer.NewTCPPrinter(host, port)
		},
	}
	for _, c := range configs {
		if !validRoutingID(c.TenantID) || !validRoutingID(c.PrinterID) ||
			strings.TrimSpace(c.Host) == "" || c.Host != strings.TrimSpace(c.Host) ||
			c.Port < 1 || c.Port > 65535 {
			return nil, errors.New("invalid routed printer identity or configured endpoint")
		}
		if c.DocumentType != "kot" && c.DocumentType != "receipt" {
			return nil, errors.New("invalid routed printer document type")
		}
		if (c.DocumentType == "kot" && !validRoutingID(c.StationID)) ||
			(c.StationID != "" && !validRoutingID(c.StationID)) {
			return nil, errors.New("invalid configured station")
		}
		if r.tenant == "" {
			r.tenant = c.TenantID
		}
		if r.tenant != c.TenantID {
			return nil, errors.New("routed bridge configuration must be scoped to one tenant")
		}
		if _, exists := r.routes[c.PrinterID]; exists {
			return nil, errors.New("duplicate configured printerId")
		}
		r.routes[c.PrinterID] = c
	}
	spool, err := NewDurablePrintSpool(directory)
	if err != nil {
		return nil, err
	}
	r.spool = spool
	return r, nil
}

func routeFingerprint(c routedPrinterConfig) string {
	data, _ := json.Marshal(c)
	digest := sha256.Sum256(data)
	return hex.EncodeToString(digest[:])
}

func (r *routedPrinterService) lookup(tenant, id, station, document string) (routedPrinterConfig, bool) {
	c, ok := r.routes[id]
	return c, ok && tenant == r.tenant && c.TenantID == tenant &&
		c.StationID == station && c.DocumentType == document
}

func (r *routedPrinterService) save(job SpoolJob) error {
	// All routed state transitions are serialized by r.mu. The routed
	// directory is private to this bridge process.
	return writeSpoolJob(r.spool.jobPath(job.ID), job)
}

func routedResponse(req *PrintRequest, job SpoolJob) PrintResponse {
	resp := PrintResponse{
		OrderID: req.OrderID, PrintJobID: req.PrintJobID,
		PrinterID: req.PrinterID, QueueID: job.ID,
	}
	switch job.RouteState {
	case "SENT":
		resp.Success = true
		resp.Status = "ROUTED_SENT"
		resp.Message = "Bytes accepted by printer transport; physical output not confirmed"
	case "IN_FLIGHT", "UNKNOWN":
		resp.Status = "ROUTED_UNKNOWN"
		resp.Message = "Transmission uncertain; operator reconciliation required"
	case "BLOCKED":
		resp.Status = "ROUTED_BLOCKED"
		resp.Message = "Configured destination changed or is unavailable for this job"
	default:
		resp.Queued = true
		resp.Status = "ROUTED_PENDING"
		resp.Message = "Routed print job persisted for delivery"
	}
	return resp
}

func routedFailure(req *PrintRequest, message string) PrintResponse {
	return PrintResponse{
		OrderID: req.OrderID, PrintJobID: req.PrintJobID, PrinterID: req.PrinterID,
		Status: StatusPrintError, Message: message,
	}
}

func (r *routedPrinterService) submit(req *PrintRequest) PrintResponse {
	if err := req.Validate(); err != nil {
		return routedFailure(req, "Invalid routed print request")
	}
	if !req.HasRouting() || req.OpenCashDrawer {
		return routedFailure(req, "Explicit routed jobs cannot trigger the cash drawer")
	}
	if req.Action != "" && req.Action != "print" && req.Action != "reprint" {
		return routedFailure(req, "Unsupported routed print action")
	}
	config, ok := r.lookup(req.TenantID, req.PrinterID, req.StationID, req.DocumentType)
	if !ok {
		return routedFailure(req, "Printer, tenant, station or document type is not configured")
	}
	var data []byte
	if req.DocumentType == "kot" {
		var err error
		data, err = req.ToKOTBytes()
		if err != nil {
			return routedFailure(req, "KOT formatting failed")
		}
	} else {
		if strings.TrimSpace(req.Timestamp) == "" {
			return routedFailure(req, "Routed receipt requires the original receipt timestamp")
		}
		data = printer.GenerateReceipt(req.ToReceiptData())
	}

	r.mu.Lock()
	defer r.mu.Unlock()

	job, err := r.spool.EnqueueRouted(req.TenantID, req.OrderID, req.PrintJobID,
		req.PrinterID, req.DocumentType, data)
	if err != nil {
		return routedFailure(req, "Could not persist routed job or conflicting job identity")
	}
	fingerprint := routeFingerprint(config)
	if job.RouteFingerprint == "" {
		if job.RouteState != "" {
			return routedFailure(req, "Existing routed job has incomplete destination metadata")
		}
		job.RouteFingerprint = fingerprint
		job.RouteStationID = req.StationID
		job.RouteState = "PENDING"
		if err := r.save(job); err != nil {
			return routedFailure(req, "Could not bind durable job to configured destination")
		}
	} else if job.RouteFingerprint != fingerprint || job.RouteStationID != req.StationID {
		return routedFailure(req, "Existing job is bound to another destination; reconcile first")
	}
	if job.RouteState == "PENDING" {
		select {
		case r.wake <- struct{}{}:
		default:
		}
	}
	return routedResponse(req, job)
}

// drain processes each configured destination independently. A failed dial is
// safe to retry. After a write is attempted, uncertainty is never auto-replayed.
func (r *routedPrinterService) drain(ctx context.Context) error {
	r.mu.Lock()
	files, err := filepath.Glob(filepath.Join(r.spool.dir, "*.json"))
	if err != nil {
		r.mu.Unlock()
		return err
	}
	jobs := make([]SpoolJob, 0, len(files))
	var firstErr error
	for _, file := range files {
		job, readErr := readSpoolJob(file)
		if readErr != nil {
			if firstErr == nil {
				firstErr = readErr
			}
			continue
		}
		if job.RouteState == "PENDING" && job.RouteFingerprint != "" {
			jobs = append(jobs, job)
		}
	}
	r.mu.Unlock()

	sort.Slice(jobs, func(i, j int) bool {
		if jobs[i].CreatedAt.Equal(jobs[j].CreatedAt) {
			return jobs[i].ID < jobs[j].ID
		}
		return jobs[i].CreatedAt.Before(jobs[j].CreatedAt)
	})
	blocked := make(map[string]bool)
	for _, candidate := range jobs {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if blocked[candidate.PrinterID] {
			continue
		}
		r.mu.Lock()
		dialFailed, processErr := r.deliver(candidate.ID)
		r.mu.Unlock()
		if dialFailed {
			blocked[candidate.PrinterID] = true
		}
		if processErr != nil && firstErr == nil {
			firstErr = processErr
		}
	}
	return firstErr
}

// deliver is called with r.mu held.
func (r *routedPrinterService) deliver(id string) (bool, error) {
	job, err := readSpoolJob(r.spool.jobPath(id))
	if err != nil {
		return false, err
	}
	if job.RouteState != "PENDING" || job.RouteFingerprint == "" {
		return false, nil
	}
	config, ok := r.lookup(job.TenantID, job.PrinterID, job.RouteStationID, job.DocumentType)
	if !ok || routeFingerprint(config) != job.RouteFingerprint {
		job.RouteState = "BLOCKED"
		return false, r.save(job)
	}
	conn, err := r.dial(config.Host, config.Port)
	if err != nil {
		// No print bytes were sent; keep it pending for the next cycle.
		return true, nil
	}
	defer conn.Close()

	// Persist BEFORE sending. If the bridge stops here or after the write,
	// IN_FLIGHT is reported as unknown and never automatically replayed.
	job.RouteState = "IN_FLIGHT"
	if err := r.save(job); err != nil {
		return false, err
	}
	n, _, writeErr := conn.Write(job.Data)
	if writeErr != nil || n != len(job.Data) {
		job.RouteState = "UNKNOWN"
	} else {
		job.RouteState = "SENT"
	}
	return false, r.save(job)
}

// ConfigureRoutedPrinters is called before Start, with local operator config.
// A separate spool directory prevents legacy receipt replay of routed jobs.
func (s *Server) ConfigureRoutedPrinters(raw string) error {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	if s.spool == nil {
		return errors.New("existing durable spool required for printer routing")
	}
	service, err := newRoutedPrinterService(raw, filepath.Join(s.spool.dir, "routed"))
	if err != nil {
		return err
	}
	s.routedPrinting = service
	return nil
}

func (s *Server) RunRoutedSpool(ctx context.Context) {
	r := s.routedPrinting
	if r == nil {
		return
	}
	ticker := time.NewTicker(wsSpoolRetryInterval)
	defer ticker.Stop()
	for {
		if err := r.drain(ctx); err != nil && ctx.Err() == nil {
			s.logger.Printf("[routed-print] queue processing error: %v", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-r.wake:
		case <-ticker.C:
		}
	}
}
