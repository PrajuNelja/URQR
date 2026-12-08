// Package printer — qr.go
// Implements standard ESC/POS 2D QR Code commands (GS ( k, Function 165/167/169/180/181).
// Pure Go, CGO_ENABLED=0 compatible.
package printer

import (
	"bytes"
	"errors"
	"fmt"
)

// QRModel selects the ESC/POS QR Code model.
type QRModel byte

const (
	QRModel1 QRModel = 49 // Model 1 (Function 65, n1=49)
	QRModel2 QRModel = 50 // Model 2 (Function 65, n1=50) — recommended default
)

// QRErrorCorrection selects the QR error correction level (Function 69).
type QRErrorCorrection byte

const (
	QRECL QRErrorCorrection = 48 // ~7% recovery
	QRECM QRErrorCorrection = 49 // ~15% recovery (default)
	QRECQ QRErrorCorrection = 50 // ~25% recovery
	QRECH QRErrorCorrection = 51 // ~30% recovery
)

const (
	defaultQRModuleSize uint8 = 6
	minQRModuleSize     uint8 = 1
	maxQRModuleSize     uint8 = 16
	maxQRPayloadBytes         = 7089
)

// GSQRSelectModel returns GS ( k pL pH cn fn n1 n2 — select QR model (Fn 65).
func GSQRSelectModel(model QRModel) []byte {
	if model != QRModel1 && model != QRModel2 {
		model = QRModel2
	}
	return []byte{GS, 0x28, 0x6B, 0x04, 0x00, 0x31, 0x41, byte(model), 0x00}
}

// GSQRSetSize returns GS ( k pL pH cn fn n — set QR module size in dots (Fn 67).
func GSQRSetSize(moduleSize uint8) []byte {
	if moduleSize == 0 {
		moduleSize = defaultQRModuleSize
	} else if moduleSize < minQRModuleSize {
		moduleSize = minQRModuleSize
	} else if moduleSize > maxQRModuleSize {
		moduleSize = maxQRModuleSize
	}
	return []byte{GS, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x43, moduleSize}
}

// GSQRSetErrorCorrection returns GS ( k pL pH cn fn n — set QR error correction level (Fn 69).
func GSQRSetErrorCorrection(level QRErrorCorrection) []byte {
	if level < QRECL || level > QRECH {
		level = QRECM
	}
	return []byte{GS, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x45, byte(level)}
}

// GSQRStoreData returns GS ( k pL pH cn fn m d1...dk — store QR data in symbol storage (Fn 80).
func GSQRStoreData(data string) ([]byte, error) {
	if len(data) == 0 {
		return nil, errors.New("qr payload cannot be empty")
	}
	if len(data) > maxQRPayloadBytes {
		return nil, fmt.Errorf("qr payload length %d exceeds max %d bytes", len(data), maxQRPayloadBytes)
	}

	// p = 3 header bytes (cn=0x31, fn=0x50, m=0x30) + len(data)
	p := len(data) + 3
	pL := byte(p & 0xFF)
	pH := byte((p >> 8) & 0xFF)

	var buf bytes.Buffer
	buf.Grow(4 + p)
	buf.Write([]byte{GS, 0x28, 0x6B, pL, pH, 0x31, 0x50, 0x30})
	buf.WriteString(data)
	return buf.Bytes(), nil
}

// GSQRPrintSymbol returns GS ( k pL pH cn fn m — print the stored QR symbol (Fn 81).
func GSQRPrintSymbol() []byte {
	return []byte{GS, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x51, 0x30}
}

// GSQRCode builds the complete 5-step ESC/POS 2D QR Code byte sequence:
// select Model 2 -> set module size -> set error correction -> store data -> print symbol.
func GSQRCode(data string, moduleSize uint8, level QRErrorCorrection) ([]byte, error) {
	storeCmd, err := GSQRStoreData(data)
	if err != nil {
		return nil, err
	}

	var buf bytes.Buffer
	buf.Write(GSQRSelectModel(QRModel2))
	buf.Write(GSQRSetSize(moduleSize))
	buf.Write(GSQRSetErrorCorrection(level))
	buf.Write(storeCmd)
	buf.Write(GSQRPrintSymbol())
	return buf.Bytes(), nil
}
