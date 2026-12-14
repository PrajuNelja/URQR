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
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/nelja/urqr-bridge/printer"
	"github.com/nelja/urqr-bridge/ws"
)

func main() {
	logger := log.New(os.Stdout, "[urqr-bridge] ", log.LstdFlags|log.LUTC)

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
	logger.Printf("HTTP Health/Ready server configured on :%s", httpPort)
	logger.Printf("WebSocket Print Daemon configured on :%s", wsPort)
	logger.Printf("Target Thermal Printer: %s:%d", printerHost, printerPort)

	// 1. Initialize WebSocket Server
	wsServer := ws.NewServer(":"+wsPort, nil, logger)
	if err := wsServer.Start(); err != nil {
		logger.Printf("Failed to start WebSocket daemon: %v", err)
		os.Exit(1)
	}

	// 2. Printer auto-reconnect and health monitoring loop
	stopMonitor := make(chan struct{})
	go runPrinterMonitor(printerHost, printerPort, wsServer, logger, stopMonitor, printerMonitorInterval)

	// 3. HTTP Server (/health, /ready, /status)
	mux := http.NewServeMux()
	mux.HandleFunc("/health", healthHandler)
	mux.HandleFunc("/ready", readyHandler)
	mux.HandleFunc("/status", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = fmt.Fprintf(w, `{"service":"urqr-bridge","httpPort":"%s","wsPort":"%s","printerTarget":"%s:%d"}`,
			httpPort, wsPort, printerHost, printerPort)
	})

	httpServer := &http.Server{
		Addr:         ":" + httpPort,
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

	shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer cancel()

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
				if _, err := activePrinter.Send(printer.ESCInit()); err != nil {
					logger.Printf("[printer-monitor] Keep-alive ping failed: %v", err)
					connect()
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

func readyHandler(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(`{"status":"READY"}`))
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
