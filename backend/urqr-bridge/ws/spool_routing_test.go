package ws

import "testing"

func TestRoutedSpoolDistinctStations(t *testing.T) {
	spool, err := NewDurablePrintSpool(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}

	first, err := spool.EnqueueRouted(
		"hotel-a", "order-101", "kot-101-a",
		"tandoor", "kot", []byte("Paneer Tikka"),
	)
	if err != nil {
		t.Fatal(err)
	}

	second, err := spool.EnqueueRouted(
		"hotel-a", "order-101", "kot-101-b",
		"beverage", "kot", []byte("Lime Soda"),
	)
	if err != nil {
		t.Fatal(err)
	}

	if first.ID == second.ID {
		t.Fatal("distinct station jobs were deduplicated")
	}

	count, err := spool.Count()
	if err != nil || count != 2 {
		t.Fatalf("expected two jobs, got %d: %v", count, err)
	}
}

func TestRoutedSpoolDuplicateJob(t *testing.T) {
	spool, err := NewDurablePrintSpool(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}

	data := []byte("Paneer Tikka")

	first, err := spool.EnqueueRouted(
		"hotel-a", "order-101", "kot-101-a",
		"tandoor", "kot", data,
	)
	if err != nil {
		t.Fatal(err)
	}

	second, err := spool.EnqueueRouted(
		"hotel-a", "order-101", "kot-101-a",
		"tandoor", "kot", data,
	)
	if err != nil {
		t.Fatal(err)
	}

	if first.ID != second.ID {
		t.Fatal("duplicate logical job created another entry")
	}

	_, err = spool.EnqueueRouted(
		"hotel-a", "order-101", "kot-101-a",
		"beverage", "kot", data,
	)

	if err == nil {
		t.Fatal("conflicting destination was accepted")
	}
}

func TestRoutedSpoolLegacyCompatibility(t *testing.T) {
	spool, err := NewDurablePrintSpool(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}

	first, err := spool.Enqueue("order-101", []byte("receipt"))
	if err != nil {
		t.Fatal(err)
	}

	second, err := spool.Enqueue("order-101", []byte("receipt"))
	if err != nil {
		t.Fatal(err)
	}

	if first.ID != second.ID {
		t.Fatal("legacy receipt deduplication changed")
	}
}
