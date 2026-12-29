// URQR Bridge — Entry point
// Nelja Tech | Phase 1
//
// urqr-bridge is a lightweight Go daemon that provides:
// 1. High-speed local WebSocket print server on ws://localhost:9101 for desktop POS (Tauri v2).
// 2. Health check and readiness HTTP endpoints on http://localhost:9090.
// 3. Raw TCP ESC/POS thermal printer forwarding with auto-reconnect and heartbeat.
//
// Architecture constraint: single-process, CGO_ENABLED=0, zero external runtime dependencies.

package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/nelja/urqr-bridge/printer"
	"github.com/nelja/urqr-bridge/ws"
)

func main() {
	logger := log.New(os.Stdout, "[urqr-bridge] ", log.LstdFlags|log.LUTC)

	bindHost := getEnv("BRIDGE_BIND_HOST", "127.0.0.1")
	httpPort := getEnv("BRIDGE_PORT", "9090")
	wsPort := getEnv("WS_PORT", "9101")
	printerHost := getEnv("PRINTER_HOST", "127.0.0.1")
	printerPortStr := getEnv("PRINTER_PORT", "9100")
	printerPort, err := strconv.Atoi(printerPortStr)
	if err != nil || printerPort <= 0 {
		printerPort = 9100
	}
	httpReadTimeout := getEnvDuration("BRIDGE_HTTP_READ_TIMEOUT", 10*time.Second)
	httpWriteTimeout := getEnvDuration("BRIDGE_HTTP_WRITE_TIMEOUT", 10*time.Second)
	httpIdleTimeout := getEnvDuration("BRIDGE_HTTP_IDLE_TIMEOUT", 60*time.Second)
	shutdownTimeout := getEnvDuration("BRIDGE_SHUTDOWN_TIMEOUT", 10*time.Second)
	printerMonitorInterval := getEnvDuration("BRIDGE_PRINTER_MONITOR_INTERVAL", 5*time.Second)

	logger.Printf("URQR Bridge initializing...")
	logger.Printf("HTTP Health/Ready server configured on %s:%s", bindHost, httpPort)
	logger.Printf("WebSocket Print Daemon configured on %s:%s", bindHost, wsPort)
	logger.Printf("Target Thermal Printer: %s:%d", printerHost, printerPort)

	// 1. Initialize WebSocket Server
	spool, err := ws.NewDurablePrintSpool(bridgeSpoolDirectory())
	if err != nil {
		logger.Printf("Failed to initialize durable print spool: %v", err)
		os.Exit(1)
	}
	wsServer := ws.NewServerWithSpool(bindHost+":"+wsPort, nil, logger, spool)
	routingConfig := strings.TrimSpace(os.Getenv("URQR_PRINTER_ROUTES"))
	if routingConfig != "" && bindHost != "127.0.0.1" && bindHost != "localhost" {
		logger.Println("Routed printing requires a loopback bridge binding")
		os.Exit(1)
	}
	if err := wsServer.ConfigureRoutedPrinters(routingConfig); err != nil {
		logger.Printf("Invalid optional routed printer configuration: %v", err)
		os.Exit(1)
	}
	if err := wsServer.Start(); err != nil {
		logger.Printf("Failed to start WebSocket daemon: %v", err)
		os.Exit(1)
	}

	routedCtx, cancelRouted := context.WithCancel(context.Background())
	defer cancelRouted()
	routedDone := make(chan struct{})
	go func() {
		defer close(routedDone)
		wsServer.RunRoutedSpool(routedCtx)
	}()

	// 2. Printer auto-reconnect and health monitoring loop
	stopMonitor := make(chan struct{})
	go runPrinterMonitor(printerHost, printerPort, wsServer, logger, stopMonitor, printerMonitorInterval)

	// 3. HTTP Server (/health, /ready, /status)
	mux := http.NewServeMux()
	mux.HandleFunc("/health", healthHandler)
	mux.HandleFunc("/ready", func(w http.ResponseWriter, _ *http.Request) { readyHandler(w, wsServer) })
	mux.HandleFunc("/status", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		snapshot := wsServer.Snapshot()
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(map[string]any{
			"service": "urqr-bridge", "httpPort": httpPort, "wsPort": wsPort,
			"printerTarget": fmt.Sprintf("%s:%d", printerHost, printerPort), "bridge": snapshot,
		})
	})

	httpServer := &http.Server{
		Addr:         bindHost + ":" + httpPort,
		Handler:      mux,
		ReadTimeout:  httpReadTimeout,
		WriteTimeout: httpWriteTimeout,
		IdleTimeout:  httpIdleTimeout,
	}

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)

	go func() {
		logger.Printf("HTTP server listening on :%s", httpPort)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			logger.Printf("HTTP ListenAndServe failed: %v", err)
			select {
			case quit <- syscall.SIGTERM:
			default:
			}
		}
	}()

	// 4. Graceful shutdown on SIGINT / SIGTERM
	sig := <-quit
	logger.Printf("Received signal %v. Initiating graceful shutdown...", sig)

	close(stopMonitor)
	cancelRouted()

	shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer cancel()

	select {
	case <-routedDone:
	case <-shutdownCtx.Done():
	}
	if err := wsServer.Stop(shutdownCtx); err != nil {
		logger.Printf("WebSocket server shutdown error: %v", err)
	}
	if err := httpServer.Shutdown(shutdownCtx); err != nil {
		logger.Printf("HTTP server shutdown error: %v", err)
	}

	logger.Println("Bridge stopped cleanly.")
}

func runPrinterMonitor(host string, port int, wsServer *ws.Server, logger *log.Logger, stopCh <-chan struct{}, interval time.Duration) {
	if interval <= 0 {
		interval = 5 * time.Second
	}
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	var activePrinter printer.Printer
	wasConnected := false

	connect := func() {
		if activePrinter != nil {
			_ = activePrinter.Close()
			activePrinter = nil
		}
		p, err := printer.NewTCPPrinter(host, port)
		if err != nil {
			if wasConnected {
				logger.Printf("[printer-monitor] Printer at %s:%d disconnected (%v)", host, port, err)
				wsServer.BroadcastStatus(ws.StatusPrinterOffline, fmt.Sprintf("Printer disconnected: %v", err))
				wasConnected = false
			}
			wsServer.SetPrinter(nil)
			return
		}

		activePrinter = p
		wsServer.SetPrinter(p)
		if !wasConnected {
			logger.Printf("[printer-monitor] Connected to thermal printer at %s:%d", host, port)
			wsServer.BroadcastStatus(ws.StatusPrinterReady, fmt.Sprintf("Connected to thermal printer at %s:%d", host, port))
			wasConnected = true
		} else if wsServer.Snapshot().Status != ws.StatusPrinterReady {
			wsServer.BroadcastStatus(ws.StatusPrinterReady, fmt.Sprintf("Reconnected to thermal printer at %s:%d", host, port))
		}
	}

	// Initial immediate dial attempt
	connect()

	for {
		select {
		case <-stopCh:
			if activePrinter != nil {
				_ = activePrinter.Close()
			}
			return
		case <-ticker.C:
			// Ping check if connected
			if activePrinter != nil {
				if err := wsServer.PingPrinter(); err != nil {
					logger.Printf("[printer-monitor] Keep-alive ping failed: %v", err)
					wsServer.BroadcastStatus(ws.StatusPrinterOffline, "Printer heartbeat failed; attempting reconnect")
					wasConnected = false
					connect()
				} else if wsServer.Snapshot().Status != ws.StatusPrinterReady {
					wsServer.BroadcastStatus(ws.StatusPrinterReady, fmt.Sprintf("Printer heartbeat restored at %s:%d", host, port))
					wasConnected = true
				}
			} else {
				connect()
			}
		}
	}
}

func healthHandler(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(`{"status":"UP","service":"urqr-bridge"}`))
}

func readyHandler(w http.ResponseWriter, server *ws.Server) {
	w.Header().Set("Content-Type", "application/json")
	snapshot := server.Snapshot()
	if !snapshot.PrinterConnected {
		w.WriteHeader(http.StatusServiceUnavailable)
		_ = json.NewEncoder(w).Encode(map[string]any{"status": "DEGRADED", "bridge": snapshot})
		return
	}
	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(map[string]any{"status": "READY", "bridge": snapshot})
}

func bridgeSpoolDirectory() string {
	if configured := os.Getenv("BRIDGE_SPOOL_DIR"); configured != "" {
		return configured
	}
	if programData := os.Getenv("ProgramData"); programData != "" {
		return filepath.Join(programData, "URQR Bridge", "spool")
	}
	if cacheDir, err := os.UserCacheDir(); err == nil && cacheDir != "" {
		return filepath.Join(cacheDir, "urqr-bridge", "spool")
	}
	return filepath.Join(os.TempDir(), "urqr-bridge", "spool")
}

func getEnv(key, fallback string) string {
	if val := os.Getenv(key); val != "" {
		return val
	}
	return fallback
}

func getEnvDuration(key string, fallback time.Duration) time.Duration {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return fallback
	}
	if parsed, err := time.ParseDuration(raw); err == nil && parsed > 0 {
		return parsed
	}
	if seconds, err := strconv.Atoi(raw); err == nil && seconds > 0 {
		return time.Duration(seconds) * time.Second
	}
	return fallback
}
