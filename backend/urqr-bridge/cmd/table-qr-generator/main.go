// Command table-qr-generator generates ESC/POS Table QR Sticker binary payloads
// (58mm and 80mm profiles) and optionally dispatches them to a TCP ESC/POS printer
// or virtual printer simulator (e.g. 127.0.0.1:9100).
//
// Usage:
//
//	go run ./cmd/table-qr-generator -host=order.urqr.in -hotel=HTLGRA0001 -table=T-04 -name="GRAND HORIZON"
//	go run ./cmd/table-qr-generator -printer-host=127.0.0.1 -printer-port=9100
package main

import (
	"encoding/base64"
	"flag"
	"fmt"
	"os"
	"strings"

	"github.com/nelja/urqr-bridge/printer"
)

func buildStickerPayload(
	host, hotelCode, tableCode, hotelName string,
	rollMM int,
) ([]byte, string, error) {
	roll := printer.RollWidth80mm
	if rollMM == 58 {
		roll = printer.RollWidth58mm
	}

	data := printer.TableQRStickerData{
		Host:      host,
		HotelCode: hotelCode,
		TableCode: tableCode,
		HotelName: hotelName,
		RollWidth: roll,
	}

	url, err := printer.BuildTableQRURL(data.Host, data.HotelCode, data.TableCode)
	if err != nil {
		return nil, "", err
	}

	raw, err := printer.GenerateTableQRSticker(data)
	if err != nil {
		return nil, "", err
	}
	return raw, url, nil
}

func formatHex(data []byte) string {
	var sb strings.Builder
	for i, b := range data {
		sb.WriteString(fmt.Sprintf("%02X ", b))
		if (i+1)%16 == 0 {
			sb.WriteString("\n")
		}
	}
	return sb.String()
}

func main() {
	hostFlag := flag.String("host", "order.urqr.in", "Public ordering host for QR URL")
	hotelFlag := flag.String("hotel", "HTLGRA0001", "Hotel public code")
	tableFlag := flag.String("table", "T-04", "Table code")
	nameFlag := flag.String("name", "GRAND HORIZON HOTEL & RESTAURANT", "Hotel display name")
	rollFlag := flag.Int("roll", 80, "Thermal roll width in mm: 58 or 80")
	outFlag := flag.String("out", "", "Optional output binary file path")
	printerHostFlag := flag.String("printer-host", "", "Optional TCP printer host (e.g. 127.0.0.1)")
	printerPortFlag := flag.Int("printer-port", 9100, "Target TCP printer port")
	flag.Parse()

	raw, qrURL, err := buildStickerPayload(*hostFlag, *hotelFlag, *tableFlag, *nameFlag, *rollFlag)
	if err != nil {
		fmt.Fprintf(os.Stderr, "[ERROR] Failed to generate table QR sticker: %v\n", err)
		os.Exit(1)
	}

	fmt.Printf("====================================================================\n")
	fmt.Printf("  URQR TABLE QR STICKER — %dmm PROFILE\n", *rollFlag)
	fmt.Printf("====================================================================\n")
	fmt.Printf("QR Target URL : %s\n", qrURL)
	fmt.Printf("Payload Size  : %d bytes\n", len(raw))

	if *outFlag != "" {
		if err := os.WriteFile(*outFlag, raw, 0644); err != nil {
			fmt.Fprintf(os.Stderr, "[ERROR] Failed to write %s: %v\n", *outFlag, err)
			os.Exit(1)
		}
		fmt.Printf("[+] Wrote binary payload: %s\n", *outFlag)
	}

	fmt.Printf("\n--- [BASE64] ---\n%s\n", base64.StdEncoding.EncodeToString(raw))
	fmt.Printf("\n--- [HEX DUMP] ---\n%s\n", formatHex(raw))

	if *printerHostFlag != "" {
		p, err := printer.NewTCPPrinter(*printerHostFlag, *printerPortFlag)
		if err != nil {
			fmt.Fprintf(os.Stderr, "[ERROR] TCP dial %s:%d failed: %v\n", *printerHostFlag, *printerPortFlag, err)
			os.Exit(1)
		}
		defer p.Close()

		elapsed, err := p.Send(raw)
		if err != nil {
			fmt.Fprintf(os.Stderr, "[ERROR] TCP print write failed: %v\n", err)
			os.Exit(1)
		}
		fmt.Printf("[+] Dispatched Table QR sticker to %s:%d in %s\n", *printerHostFlag, *printerPortFlag, elapsed)
	}
}
