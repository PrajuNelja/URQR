package ws

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

const maxSpoolJobs = 1000
const maxPrintJobBytes = 512 * 1024
const maxSpoolBytes = 64 * 1024 * 1024

// DurablePrintSpool stores ESC/POS jobs on local disk while the printer is offline.
// File permissions restrict receipts to the bridge account; filenames contain no order data.
type DurablePrintSpool struct {
	dir string
	mu  sync.Mutex
}

type SpoolJob struct {
	RouteState       string    `json:"routeState,omitempty"`
	RouteFingerprint string    `json:"routeFingerprint,omitempty"`
	RouteStationID   string    `json:"routeStationId,omitempty"`
	TenantID         string    `json:"tenantId,omitempty"`
	PrintJobID       string    `json:"printJobId,omitempty"`
	PrinterID        string    `json:"printerId,omitempty"`
	DocumentType     string    `json:"documentType,omitempty"`
	ID               string    `json:"id"`
	OrderID          string    `json:"orderId,omitempty"`
	CreatedAt        time.Time `json:"createdAt"`
	Data             []byte    `json:"data"`
}

func NewDurablePrintSpool(dir string) (*DurablePrintSpool, error) {
	if strings.TrimSpace(dir) == "" {
		return nil, errors.New("print spool directory is required")
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, fmt.Errorf("create print spool directory: %w", err)
	}
	if err := os.Chmod(dir, 0700); err != nil {
		return nil, fmt.Errorf("restrict print spool directory permissions: %w", err)
	}
	return &DurablePrintSpool{dir: dir}, nil
}

// Enqueue is idempotent while a job is pending: a client retry for the same order
// reuses the existing durable spool entry instead of creating another receipt.
func (s *DurablePrintSpool) Enqueue(orderID string, data []byte) (SpoolJob, error) {
	key := strings.TrimSpace(orderID)
	if key == "" {
		contentDigest := sha256.Sum256(data)
		key = "anonymous-" + hex.EncodeToString(contentDigest[:])
	}

	return s.enqueueJob(key, SpoolJob{
		OrderID: orderID,
		Data:    data,
	})
}

// EnqueueRouted stores a distinct logical print job and its intended destination.
func (s *DurablePrintSpool) EnqueueRouted(
	tenantID, orderID, printJobID, printerID, documentType string,
	data []byte,
) (SpoolJob, error) {
	tenantID = strings.TrimSpace(tenantID)
	orderID = strings.TrimSpace(orderID)
	printJobID = strings.TrimSpace(printJobID)
	printerID = strings.TrimSpace(printerID)
	documentType = strings.ToLower(strings.TrimSpace(documentType))

	if tenantID == "" || orderID == "" || printJobID == "" || printerID == "" {
		return SpoolJob{}, errors.New("routed print job requires tenant, order, job and printer identifiers")
	}

	if documentType != "kot" && documentType != "receipt" {
		return SpoolJob{}, errors.New("unsupported routed document type")
	}

	keyData, err := json.Marshal([]string{tenantID, printJobID})
	if err != nil {
		return SpoolJob{}, err
	}

	return s.enqueueJob("routed-v1:"+string(keyData), SpoolJob{
		TenantID:     tenantID,
		OrderID:      orderID,
		PrintJobID:   printJobID,
		PrinterID:    printerID,
		DocumentType: documentType,
		Data:         data,
	})
}

func (s *DurablePrintSpool) enqueueJob(key string, job SpoolJob) (SpoolJob, error) {
	data := job.Data
	if len(data) == 0 || len(data) > maxPrintJobBytes {
		return SpoolJob{}, fmt.Errorf("print job must be between 1 byte and %d KiB", maxPrintJobBytes/1024)
	}

	digest := sha256.Sum256([]byte(key))
	job.ID = hex.EncodeToString(digest[:])
	job.CreatedAt = time.Now().UTC()
	job.Data = append([]byte(nil), data...)

	path := s.jobPath(job.ID)

	s.mu.Lock()
	defer s.mu.Unlock()
	if existing, err := readSpoolJob(path); err == nil {

		if job.PrintJobID != "" {
			if existing.TenantID != job.TenantID ||
				existing.OrderID != job.OrderID ||
				existing.PrintJobID != job.PrintJobID ||
				existing.PrinterID != job.PrinterID ||
				existing.DocumentType != job.DocumentType ||
				string(existing.Data) != string(job.Data) {
				return SpoolJob{}, errors.New("conflicting routed print job identity")
			}
		}
		return existing, nil
	} else if !errors.Is(err, os.ErrNotExist) {
		return SpoolJob{}, fmt.Errorf("read existing print spool entry: %w", err)
	}
	files, err := filepath.Glob(filepath.Join(s.dir, "*.json"))
	if err != nil {
		return SpoolJob{}, fmt.Errorf("list print spool entries: %w", err)
	}
	if len(files) >= maxSpoolJobs {
		return SpoolJob{}, fmt.Errorf("print spool is full (%d pending jobs)", maxSpoolJobs)
	}
	var spoolBytes int64
	for _, existingPath := range files {
		info, statErr := os.Stat(existingPath)
		if statErr != nil {
			return SpoolJob{}, fmt.Errorf("inspect print spool entry: %w", statErr)
		}
		spoolBytes += info.Size()
	}
	estimatedJobSize := int64(len(data))*4/3 + 512
	if spoolBytes+estimatedJobSize > maxSpoolBytes {
		return SpoolJob{}, fmt.Errorf("print spool is full (%d MiB maximum)", maxSpoolBytes/(1024*1024))
	}
	if err := writeSpoolJob(path, job); err != nil {
		return SpoolJob{}, err
	}
	return job, nil
}

func (s *DurablePrintSpool) Next() (*SpoolJob, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	files, err := filepath.Glob(filepath.Join(s.dir, "*.json"))
	if err != nil {
		return nil, fmt.Errorf("list print spool entries: %w", err)
	}
	jobs := make([]SpoolJob, 0, len(files))
	for _, path := range files {
		job, err := readSpoolJob(path)
		if err != nil {
			return nil, fmt.Errorf("read print spool entry: %w", err)
		}
		jobs = append(jobs, job)
	}
	if len(jobs) == 0 {
		return nil, nil
	}
	sort.Slice(jobs, func(i, j int) bool {
		if jobs[i].CreatedAt.Equal(jobs[j].CreatedAt) {
			return jobs[i].ID < jobs[j].ID
		}
		return jobs[i].CreatedAt.Before(jobs[j].CreatedAt)
	})
	return &jobs[0], nil
}

func (s *DurablePrintSpool) Remove(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !validSpoolID(id) {
		return errors.New("invalid print spool job ID")
	}
	if err := os.Remove(s.jobPath(id)); err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("remove delivered print spool entry: %w", err)
	}
	return nil
}

func (s *DurablePrintSpool) Count() (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	files, err := filepath.Glob(filepath.Join(s.dir, "*.json"))
	if err != nil {
		return 0, fmt.Errorf("count print spool entries: %w", err)
	}
	return len(files), nil
}

func (s *DurablePrintSpool) jobPath(id string) string {
	return filepath.Join(s.dir, id+".json")
}

func validSpoolID(id string) bool {
	if len(id) != sha256.Size*2 {
		return false
	}
	_, err := hex.DecodeString(id)
	return err == nil
}

func readSpoolJob(path string) (SpoolJob, error) {
	file, err := os.Open(path)
	if err != nil {
		return SpoolJob{}, err
	}
	defer file.Close()
	var job SpoolJob
	if err := json.NewDecoder(file).Decode(&job); err != nil {
		return SpoolJob{}, err
	}
	if !validSpoolID(job.ID) || len(job.Data) == 0 {
		return SpoolJob{}, errors.New("invalid print spool entry")
	}
	if filepath.Base(path) != job.ID+".json" || len(job.Data) > maxPrintJobBytes {
		return SpoolJob{}, errors.New("print spool entry path or size is invalid")
	}
	return job, nil
}

func writeSpoolJob(path string, job SpoolJob) error {
	file, err := os.CreateTemp(filepath.Dir(path), ".print-*.tmp")
	if err != nil {
		return fmt.Errorf("create temporary print spool entry: %w", err)
	}
	temporary := file.Name()
	defer os.Remove(temporary)
	if err := file.Chmod(0600); err != nil {
		_ = file.Close()
		return fmt.Errorf("restrict print spool entry permissions: %w", err)
	}
	if err := json.NewEncoder(file).Encode(job); err != nil {
		_ = file.Close()
		return fmt.Errorf("encode print spool entry: %w", err)
	}
	if err := file.Sync(); err != nil {
		_ = file.Close()
		return fmt.Errorf("flush print spool entry: %w", err)
	}
	if err := file.Close(); err != nil {
		return fmt.Errorf("close print spool entry: %w", err)
	}
	if err := os.Rename(temporary, path); err != nil {
		return fmt.Errorf("publish print spool entry: %w", err)
	}
	return nil
}
