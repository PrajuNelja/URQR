// Package printer — table_qr.go
// Implements the Phase 3 ESC/POS Table QR Sticker Print Template for thermal printers.
// Generates a printable sticker containing the hotel name, table label
// ("Table T-04 • Scan to Order"), and a 2D QR code encoding
// https://<host>/h/{hotelCode}/t/{tableCode}.
//
// Pure Go, CGO_ENABLED=0 compatible.
package printer

import (
	"errors"
	"fmt"
	"net/url"
	"strings"
)

// TableQRStickerData holds all fields required to format a physical table QR sticker.
type TableQRStickerData struct {
	Scheme          string            `json:"scheme,omitempty"` // "https" (default) or "http"
	Host            string            `json:"host"`
	HotelCode       string            `json:"hotelCode"`
	TableCode       string            `json:"tableCode"`
	QRToken         string            `json:"qrToken,omitempty"`
	HotelName       string            `json:"hotelName"`
	TableLabel      string            `json:"tableLabel,omitempty"` // Default: "Table <tableCode> • Scan to Order"
	FooterText      string            `json:"footerText,omitempty"` // Default: "Powered by URQR Platform"
	RollWidth       RollWidth         `json:"rollWidth,omitempty"`  // Default: RollWidth80mm (48 cols)
	QRModuleSize    uint8             `json:"qrModuleSize,omitempty"`
	ErrorCorrection QRErrorCorrection `json:"errorCorrection,omitempty"`
}

func normalizeQRHost(raw string) (string, error) {
	h := strings.TrimSpace(raw)
	h = strings.TrimPrefix(h, "https://")
	h = strings.TrimPrefix(h, "http://")
	h = strings.TrimRight(h, "/")
	if h == "" {
		return "", errors.New("host is required for table QR URL")
	}
	if strings.ContainsAny(h, " \t\r\n/?#") {
		return "", fmt.Errorf("invalid host %q for table QR URL", raw)
	}
	return h, nil
}

func validateCodeSegment(name, raw string) (string, error) {
	v := strings.TrimSpace(raw)
	if v == "" {
		return "", fmt.Errorf("%s is required for table QR URL", name)
	}
	if strings.ContainsAny(v, " \t\r\n/?#\\") {
		return "", fmt.Errorf("invalid %s %q for table QR URL", name, raw)
	}
	return v, nil
}

// BuildTableQRURL builds and validates the canonical Phase 3 customer ordering URL:
// https://<host>/h/{hotelCode}/t/{tableCode}.
func BuildTableQRURL(host, hotelCode, tableCode string) (string, error) {
	return BuildTableQRURLWithOptions("https", host, hotelCode, tableCode, "")
}

// BuildTableQRURLWithOptions builds the Phase 3 customer ordering URL with an explicit
// scheme ("https" default or "http" for local dev) and optional ?qr_token=... query param.
func BuildTableQRURLWithOptions(scheme, host, hotelCode, tableCode, qrToken string) (string, error) {
	cleanScheme := strings.ToLower(strings.TrimSpace(scheme))
	if cleanScheme == "" {
		cleanScheme = "https"
	}
	if cleanScheme != "http" && cleanScheme != "https" {
		return "", fmt.Errorf("invalid scheme %q for table QR URL", scheme)
	}
	cleanHost, err := normalizeQRHost(host)
	if err != nil {
		return "", err
	}
	cleanHotel, err := validateCodeSegment("hotelCode", hotelCode)
	if err != nil {
		return "", err
	}
	cleanTable, err := validateCodeSegment("tableCode", tableCode)
	if err != nil {
		return "", err
	}

	rawURL := fmt.Sprintf(
		"%s://%s/h/%s/t/%s",
		cleanScheme,
		cleanHost,
		url.PathEscape(cleanHotel),
		url.PathEscape(cleanTable),
	)
	if cleanToken := strings.TrimSpace(qrToken); cleanToken != "" {
		rawURL += "?qr_token=" + url.QueryEscape(cleanToken)
	}
	return rawURL, nil
}

// DefaultTableQRLabel formats the canonical table label: "Table <tableCode> • Scan to Order".
func DefaultTableQRLabel(tableCode string) string {
	return fmt.Sprintf("Table %s • Scan to Order", strings.TrimSpace(tableCode))
}

// GenerateTableQRSticker generates an ESC/POS binary byte stream for a printable
// hotel table QR sticker on 80mm (48-col) or 58mm (32-col) thermal paper.
func GenerateTableQRSticker(data TableQRStickerData) ([]byte, error) {
	hotelName := strings.TrimSpace(data.HotelName)
	if hotelName == "" {
		return nil, errors.New("hotelName is required for table QR sticker")
	}

	qrURL, err := BuildTableQRURLWithOptions(data.Scheme, data.Host, data.HotelCode, data.TableCode, data.QRToken)
	if err != nil {
		return nil, err
	}

	roll := data.RollWidth
	if roll != RollWidth58mm {
		roll = RollWidth80mm
	}

	moduleSize := data.QRModuleSize
	if moduleSize == 0 {
		if roll == RollWidth58mm {
			moduleSize = 5
		} else {
			moduleSize = 6
		}
	}

	ec := data.ErrorCorrection
	if ec < QRECL || ec > QRECH {
		ec = QRECM
	}

	tableLabel := strings.TrimSpace(data.TableLabel)
	if tableLabel == "" {
		tableLabel = DefaultTableQRLabel(data.TableCode)
	}

	footerText := strings.TrimSpace(data.FooterText)
	if footerText == "" {
		footerText = "Powered by URQR Platform"
	}

	b := NewBuilder()
	b.Justify(JustifyCenter)

	// 1. Hotel Header (DoubleHW fits half the normal column width)
	headerCols := int(roll) / 2
	if headerCols < 12 {
		headerCols = 12
	}
	b.Bold(true).FontSize(FontDoubleHW)
	for _, line := range WrapText(hotelName, headerCols) {
		b.Println(line)
	}
	b.Bold(false).FontSize(FontNormal)
	b.Println(SeparatorLine(roll))

	// 2. Table Label ("Table T-04 • Scan to Order")
	b.Bold(true)
	for _, line := range WrapText(tableLabel, int(roll)) {
		b.Println(line)
	}
	b.Bold(false).LineFeed(1)

	// 3. 2D ESC/POS QR Code Symbol
	if _, err := b.QRCodeWithOptions(qrURL, moduleSize, ec); err != nil {
		return nil, err
	}
	b.LineFeed(1)

	// 4. Human-readable fallback URL and attribution
	for _, line := range WrapText(qrURL, int(roll)) {
		b.Println(line)
	}
	b.Println(SeparatorLine(roll))
	for _, line := range WrapText(footerText, int(roll)) {
		b.Println(line)
	}

	// 5. Feed & Paper Cut
	b.LineFeed(4).Cut()
	return b.Bytes(), nil
}
