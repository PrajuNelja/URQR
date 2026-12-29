// Package ws — server.go
// Implements the local WebSocket server for Go URQR-Bridge daemon
// listening on ws://localhost:9101 for print requests from Tauri v2.
//
// Pure Go, CGO_ENABLED=0 compatible.
package ws

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
	"github.com/nelja/urqr-bridge/printer"
)

// Server coordinates WebSocket connections from desktop clients (Tauri v2).
type Server struct {
	routedPrinting *routedPrinterService
	addr           string
	server         *http.Server
	listener       net.Listener
	upgrader       websocket.Upgrader
	printer        printer.Printer
	printerLock    sync.Mutex
	dispatchMu     sync.Mutex
	spool          *DurablePrintSpool
	spoolWake      chan struct{}
	spoolCancel    context.CancelFunc
	spoolDone      chan struct{}

	clients   map[*websocket.Conn]*sync.Mutex
	clientMu  sync.RWMutex
	lastState string
	logger    *log.Logger

	// Mockable print dispatcher for tests
	PrintDispatcher func(data []byte) (time.Duration, error)
}

const (
	wsHTTPReadTimeout    = 15 * time.Second
	wsHTTPWriteTimeout   = 15 * time.Second
	wsCloseWriteTimeout  = 1 * time.Second
	wsSpoolRetryInterval = 5 * time.Second
	wsWriteTimeout       = 2 * time.Second
	wsReadTimeout        = 120 * time.Second
)

var allowedWSHosts = map[string]bool{
	"localhost":            true,
	"127.0.0.1":            true,
	"::1":                  true,
	"tauri.localhost":      true,
	"neljatech.in":         true,
	"www.neljatech.in":     true,
	"order.neljatech.in":   true,
	"pos.neljatech.in":     true,
	"waiter.neljatech.in":  true,
	"kitchen.neljatech.in": true,
	"admin.neljatech.in":   true,
}

// isAllowedWSOrigin restricts WebSocket upgrades to local POS origins, the
// deployed neljatech.in portals, Tauri, and native clients.
func isAllowedWSOrigin(r *http.Request) bool {
	origin := strings.TrimSpace(r.Header.Get("Origin"))
	if origin == "" {
		return true
	}
	u, err := url.Parse(origin)
	if err != nil {
		return false
	}
	switch strings.ToLower(u.Scheme) {
	case "tauri":
		return true
	case "http", "https":
		return allowedWSHosts[strings.ToLower(u.Hostname())]
	default:
		return false
	}
}

// NewServer initializes a WebSocket server for the specified address (e.g. ":9101").
func NewServer(addr string, p printer.Printer, logger *log.Logger) *Server {
	return NewServerWithSpool(addr, p, logger, nil)
}

// NewServerWithSpool enables durable offline print recovery when spool is non-nil.
func NewServerWithSpool(addr string, p printer.Printer, logger *log.Logger,
	spool *DurablePrintSpool) *Server {
	if logger == nil {
		logger = log.Default()
	}
	s := &Server{
		addr:      addr,
		printer:   p,
		clients:   make(map[*websocket.Conn]*sync.Mutex),
		lastState: StatusPrinterOffline,
		logger:    logger,
		spool:     spool,
		spoolWake: make(chan struct{}, 1),
		upgrader: websocket.Upgrader{
			ReadBufferSize:  4096,
			WriteBufferSize: 4096,
			CheckOrigin:     isAllowedWSOrigin,
		},
	}
	return s
}

// Start binds and starts the WebSocket server.
func (s *Server) Start() error {
	mux := http.NewServeMux()
	mux.HandleFunc("/", s.handleWebSocket)
	mux.HandleFunc("/ws", s.handleWebSocket)
	mux.HandleFunc("/status", s.handleHTTPStatus)

	ln, err := net.Listen("tcp", s.addr)
	if err != nil {
		return fmt.Errorf("failed to bind websocket server on %s: %w", s.addr, err)
	}
	s.listener = ln
	s.server = &http.Server{
		Handler:      mux,
		ReadTimeout:  wsHTTPReadTimeout,
		WriteTimeout: wsHTTPWriteTimeout,
	}

	go func() {
		s.logger.Printf("[ws-bridge] Daemon listening on %s", s.listener.Addr().String())
		if err := s.server.Serve(s.listener); err != nil && err != http.ErrServerClosed {
			s.logger.Printf("[ws-bridge] Serve error: %v", err)
		}
	}()
	if s.spool != nil {
		ctx, cancel := context.WithCancel(context.Background())
		s.spoolCancel = cancel
		s.spoolDone = make(chan struct{})
		go s.runSpool(ctx)
	}

	return nil
}

// Addr returns the network address the server is listening on.
func (s *Server) Addr() string {
	if s.listener != nil {
		return s.listener.Addr().String()
	}
	return s.addr
}

// Stop gracefully terminates the WebSocket server and disconnects clients.
func (s *Server) Stop(ctx context.Context) error {
	if s.spoolCancel != nil {
		s.spoolCancel()
		select {
		case <-s.spoolDone:
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	s.clientMu.Lock()
	conns := make([]*websocket.Conn, 0, len(s.clients))
	for conn := range s.clients {
		conns = append(conns, conn)
	}
	s.clients = make(map[*websocket.Conn]*sync.Mutex)
	s.clientMu.Unlock()

	for _, conn := range conns {
		_ = conn.WriteControl(
			websocket.CloseMessage,
			websocket.FormatCloseMessage(websocket.CloseNormalClosure, "server shutdown"),
			time.Now().Add(wsCloseWriteTimeout),
		)
		_ = conn.Close()
	}

	if s.server != nil {
		return s.server.Shutdown(ctx)
	}
	return nil
}

// BroadcastStatus publishes a printer status event to all connected WebSocket clients.
func (s *Server) BroadcastStatus(status, message string) {
	event := NewStatusEvent(status, message)
	if s.spool != nil {
		if count, err := s.spool.Count(); err == nil {
			event.PendingJobs = count
		}
	}
	data, err := json.Marshal(event)

	s.clientMu.Lock()
	s.lastState = status
	if err != nil {
		s.clientMu.Unlock()
		return
	}
	conns := make([]*websocket.Conn, 0, len(s.clients))
	for conn := range s.clients {
		conns = append(conns, conn)
	}
	s.clientMu.Unlock()

	var failed []*websocket.Conn
	for _, conn := range conns {
		if err := s.writeMessage(conn, websocket.TextMessage, data); err != nil {
			s.logger.Printf("[ws-bridge] Broadcast failed to client: %v", err)
			_ = conn.Close()
			failed = append(failed, conn)
		}
	}
	if len(failed) > 0 {
		s.clientMu.Lock()
		for _, conn := range failed {
			delete(s.clients, conn)
		}
		s.clientMu.Unlock()
	}
}

// SetPrinter dynamically updates the printer handle.
func (s *Server) SetPrinter(p printer.Printer) {
	s.printerLock.Lock()
	s.printer = p
	s.printerLock.Unlock()
	if p != nil {
		s.wakeSpool()
	}
}

// Snapshot provides the local health/status endpoints with printer and spool state.
func (s *Server) Snapshot() BridgeSnapshot {
	s.clientMu.RLock()
	state, activeClients := s.lastState, len(s.clients)
	s.clientMu.RUnlock()
	s.printerLock.Lock()
	connected := s.printer != nil
	s.printerLock.Unlock()
	pending := 0
	if s.spool != nil {
		if count, err := s.spool.Count(); err == nil {
			pending = count
		}
	}
	return BridgeSnapshot{Status: state, PrinterConnected: connected, PendingJobs: pending,
		ActiveClients: activeClients}
}

type BridgeSnapshot struct {
	Status           string `json:"status"`
	PrinterConnected bool   `json:"printerConnected"`
	PendingJobs      int    `json:"pendingJobs"`
	ActiveClients    int    `json:"activeClients"`
}

func (s *Server) Ready() bool {
	s.printerLock.Lock()
	connected := s.printer != nil
	s.printerLock.Unlock()
	return connected
}

func (s *Server) wakeSpool() {
	if s.spool == nil {
		return
	}
	select {
	case s.spoolWake <- struct{}{}:
	default:
	}
}

func (s *Server) runSpool(ctx context.Context) {
	defer close(s.spoolDone)
	ticker := time.NewTicker(wsSpoolRetryInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-s.spoolWake:
		case <-ticker.C:
		}
		for ctx.Err() == nil && s.Ready() {
			job, err := s.spool.Next()
			if err != nil {
				s.logger.Printf("[print-spool] read failed: %v", err)
				break
			}
			if job == nil {
				break
			}
			if _, err := s.dispatchPrint(job.Data); err != nil {
				s.logger.Printf("[print-spool] delivery failed for job %s; retrying in 5s: %v", job.ID, err)
				break
			}
			if err := s.spool.Remove(job.ID); err != nil {
				s.logger.Printf("[print-spool] delivered job %s but could not remove spool entry: %v", job.ID, err)
				break
			}
			pending, _ := s.spool.Count()
			s.BroadcastStatus(StatusPrinterReady, fmt.Sprintf("Queued print delivered; %d job(s) remain", pending))
		}
	}
}

func (s *Server) queueOfflinePrint(orderID string, data []byte) (SpoolJob, error) {
	if s.spool == nil {
		return SpoolJob{}, fmt.Errorf("offline print spool is not configured")
	}
	job, err := s.spool.Enqueue(orderID, data)
	if err != nil {
		return SpoolJob{}, err
	}
	return job, nil
}

func (s *Server) connWriteMutex(conn *websocket.Conn) *sync.Mutex {
	s.clientMu.RLock()
	mu := s.clients[conn]
	s.clientMu.RUnlock()
	return mu
}

func (s *Server) writeMessage(conn *websocket.Conn, messageType int, data []byte) error {
	if mu := s.connWriteMutex(conn); mu != nil {
		mu.Lock()
		defer mu.Unlock()
	}
	_ = conn.SetWriteDeadline(time.Now().Add(wsWriteTimeout))
	return conn.WriteMessage(messageType, data)
}

func (s *Server) writeJSON(conn *websocket.Conn, v any) error {
	if mu := s.connWriteMutex(conn); mu != nil {
		mu.Lock()
		defer mu.Unlock()
	}
	_ = conn.SetWriteDeadline(time.Now().Add(wsWriteTimeout))
	return conn.WriteJSON(v)
}

// handleWebSocket handles incoming WebSocket connections.
func (s *Server) handleWebSocket(w http.ResponseWriter, r *http.Request) {
	conn, err := s.upgrader.Upgrade(w, r, nil)
	if err != nil {
		s.logger.Printf("[ws-bridge] Upgrade error: %v", err)
		return
	}

	writeMu := &sync.Mutex{}
	writeMu.Lock()

	s.clientMu.Lock()
	s.clients[conn] = writeMu
	// Immediately send initial printer status to new connection
	initialStatus := s.lastState
	if initialStatus == "" {
		initialStatus = StatusPrinterReady
	}
	s.clientMu.Unlock()

	// Send initial status event before any BroadcastStatus can write to this conn
	_ = conn.SetWriteDeadline(time.Now().Add(wsWriteTimeout))
	_ = conn.WriteJSON(NewStatusEvent(initialStatus, "Connected to URQR Bridge"))
	writeMu.Unlock()

	go s.readLoop(conn)
}

// readLoop reads messages from a WebSocket client.
func (s *Server) readLoop(conn *websocket.Conn) {
	defer func() {
		s.clientMu.Lock()
		delete(s.clients, conn)
		s.clientMu.Unlock()
		_ = conn.Close()
	}()

	conn.SetReadLimit(512 * 1024) // 512KB max payload
	_ = conn.SetReadDeadline(time.Now().Add(wsReadTimeout))
	conn.SetPongHandler(func(string) error {
		return conn.SetReadDeadline(time.Now().Add(wsReadTimeout))
	})
	for {
		messageType, message, err := conn.ReadMessage()
		if err != nil {
			if websocket.IsUnexpectedCloseError(err, websocket.CloseGoingAway, websocket.CloseNormalClosure) {
				s.logger.Printf("[ws-bridge] WebSocket read error: %v", err)
			}
			break
		}
		_ = conn.SetReadDeadline(time.Now().Add(wsReadTimeout))

		if messageType == websocket.TextMessage {
			s.handleClientMessage(conn, message)
		}
	}
}

// handleClientMessage parses and dispatches client commands.
func (s *Server) handleClientMessage(conn *websocket.Conn, message []byte) {
	start := time.Now()

	// 1. Check for ping or table_qr sticker print action
	var probe struct {
		Action string `json:"action"`
	}
	if err := json.Unmarshal(message, &probe); err == nil {
		if probe.Action == "ping" {
			s.clientMu.Lock()
			status := s.lastState
			s.clientMu.Unlock()
			_ = s.writeJSON(conn, map[string]any{
				"event":     "pong",
				"timestamp": time.Now().UnixMilli(),
				"status":    status,
			})
			return
		}
		if probe.Action == "table_qr" {
			s.handleTableQRPrint(conn, message, start)
			return
		}
	}

	// 2. Deserialize PrintRequest
	req, err := DeserializePrintRequest(message)
	if err != nil {
		resp := PrintResponse{
			Success: false,
			Status:  StatusPrintError,
			Message: fmt.Sprintf("Invalid print request contract: %v", err),
		}
		_ = s.writeJSON(conn, resp)
		return
	}

	// Explicitly routed requests never enter the legacy receipt path.
	if req.HasRouting() {
		if s.routedPrinting != nil {
			_ = s.writeJSON(conn, s.routedPrinting.submit(req))
			return
		}
		_ = s.writeJSON(conn, PrintResponse{
			Success:    false,
			OrderID:    req.OrderID,
			PrintJobID: req.PrintJobID,
			PrinterID:  req.PrinterID,
			Status:     StatusPrintError,
			Message:    "Explicit printer routing is not configured",
		})
		return
	}

	// 3. Format ESC/POS Receipt Bytes
	receiptData := req.ToReceiptData()
	rawBytes := printer.GenerateReceipt(receiptData)
	cashDrawerPulse := shouldPulseCashDrawer(req)
	if cashDrawerPulse {
		rawBytes = append(rawBytes, printer.ESCCashDrawerPulse()...)
	}

	// 4. Dispatch to Printer
	latency, err := s.dispatchPrint(rawBytes)
	if err != nil {
		if job, queueErr := s.queueOfflinePrint(req.OrderID, rawBytes); queueErr == nil {
			_ = s.writeJSON(conn, PrintResponse{
				Success:   false,
				OrderID:   req.OrderID,
				Status:    StatusPrinterOffline,
				Message:   "Printer unavailable; receipt saved locally and will retry automatically",
				LatencyMs: time.Since(start).Milliseconds(),
				Queued:    true,
				QueueID:   job.ID,
			})
			s.BroadcastStatus(StatusPrinterOffline, "Printer offline; receipt queued for automatic retry")
			s.wakeSpool()
			return
		}
		resp := PrintResponse{
			Success:   false,
			OrderID:   req.OrderID,
			Status:    StatusPrinterOffline,
			Message:   fmt.Sprintf("Print dispatch failed: %v", err),
			LatencyMs: time.Since(start).Milliseconds(),
		}
		_ = s.writeJSON(conn, resp)
		s.BroadcastStatus(StatusPrinterOffline, err.Error())
		return
	}

	s.logger.Printf(
		"[print] order=%s action=%s bytes=%d escpos_init=%t full_cut=%t cash_drawer_pulse=%t",
		req.OrderID,
		req.Action,
		len(rawBytes),
		strings.Contains(string(rawBytes), string(printer.ESCInit())),
		strings.Contains(string(rawBytes), string(printer.GSFullCut())),
		cashDrawerPulse,
	)

	// 5. Send Success Response
	resp := PrintResponse{
		Success:   true,
		OrderID:   req.OrderID,
		Status:    StatusPrinterReady,
		Message:   fmt.Sprintf("Receipt printed successfully (%d bytes)", len(rawBytes)),
		LatencyMs: latency.Milliseconds(),
	}
	_ = s.writeJSON(conn, resp)
}

func (s *Server) handleTableQRPrint(conn *websocket.Conn, message []byte, start time.Time) {
	req, err := DeserializeTableQRRequest(message)
	if err != nil {
		_ = s.writeJSON(conn, PrintResponse{
			Success: false,
			Status:  StatusPrintError,
			Message: fmt.Sprintf("Invalid table_qr request: %v", err),
		})
		return
	}
	rawBytes, err := printer.GenerateTableQRSticker(req.TableQRStickerData)
	if err != nil {
		_ = s.writeJSON(conn, PrintResponse{
			Success: false,
			Status:  StatusPrintError,
			Message: fmt.Sprintf("Failed to render table QR sticker: %v", err),
		})
		return
	}
	latency, err := s.dispatchPrint(rawBytes)
	if err != nil {
		if job, queueErr := s.queueOfflinePrint(req.TableCode, rawBytes); queueErr == nil {
			_ = s.writeJSON(conn, PrintResponse{
				Success:   false,
				OrderID:   req.TableCode,
				Status:    StatusPrinterOffline,
				Message:   "Printer unavailable; table QR saved locally and will retry automatically",
				LatencyMs: time.Since(start).Milliseconds(),
				Queued:    true,
				QueueID:   job.ID,
			})
			s.BroadcastStatus(StatusPrinterOffline, "Printer offline; table QR queued for automatic retry")
			s.wakeSpool()
			return
		}
		_ = s.writeJSON(conn, PrintResponse{
			Success:   false,
			OrderID:   req.TableCode,
			Status:    StatusPrinterOffline,
			Message:   fmt.Sprintf("Table QR dispatch failed: %v", err),
			LatencyMs: time.Since(start).Milliseconds(),
		})
		s.BroadcastStatus(StatusPrinterOffline, err.Error())
		return
	}
	s.logger.Printf("[print-qr] table=%s hotel=%s bytes=%d", req.TableCode, req.HotelCode, len(rawBytes))
	_ = s.writeJSON(conn, PrintResponse{
		Success:   true,
		OrderID:   req.TableCode,
		Status:    StatusPrinterReady,
		Message:   fmt.Sprintf("Table QR sticker printed successfully (%d bytes)", len(rawBytes)),
		LatencyMs: latency.Milliseconds(),
	})
}

// dispatchPrint transmits raw bytes to the connected printer.
func (s *Server) dispatchPrint(data []byte) (time.Duration, error) {
	s.dispatchMu.Lock()
	defer s.dispatchMu.Unlock()
	if s.PrintDispatcher != nil {
		return s.PrintDispatcher(data)
	}

	s.printerLock.Lock()
	p := s.printer
	s.printerLock.Unlock()

	if p == nil {
		return 0, fmt.Errorf("no active thermal printer connected")
	}

	return p.Send(data)
}

// PingPrinter serializes the heartbeat write with receipt and recovery jobs.
func (s *Server) PingPrinter() error {
	_, err := s.dispatchPrint(printer.ESCInit())
	return err
}

func shouldPulseCashDrawer(req *PrintRequest) bool {
	return strings.EqualFold(strings.TrimSpace(req.Action), "print") &&
		req.OpenCashDrawer
}

// handleHTTPStatus returns an immediate JSON health status.
func (s *Server) handleHTTPStatus(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	snapshot := s.Snapshot()
	_ = json.NewEncoder(w).Encode(map[string]any{"service": "urqr-bridge-ws", "bridge": snapshot})
}
