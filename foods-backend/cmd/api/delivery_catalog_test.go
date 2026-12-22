package main

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/asyncsignals"
)

type stubLocalDeliveryProcessor struct {
	publications []string
	stockTasks   []domain.StockTask
	priceTasks   []domain.PriceTask
	failNext     error
}

func (s *stubLocalDeliveryProcessor) Process(_ context.Context, id string) error {
	s.publications = append(s.publications, id)
	return s.failNext
}

func (s *stubLocalDeliveryProcessor) ProcessStock(_ context.Context, task domain.StockTask) error {
	s.stockTasks = append(s.stockTasks, task)
	return s.failNext
}

func (s *stubLocalDeliveryProcessor) ProcessPrice(_ context.Context, task domain.PriceTask) error {
	s.priceTasks = append(s.priceTasks, task)
	return s.failNext
}

func TestLocalWarigooBasePathDisabledOnCloudRun(t *testing.T) {
	const local = "http://127.0.0.1:8082/api/v1/integrations/fudia"
	t.Setenv("DELIVERY_CATALOG_WARIGOO_LOCAL_BASE_PATH", local)
	t.Setenv("K_SERVICE", "")
	t.Setenv("K_REVISION", "")
	if got := localWarigooBasePathFromEnv(); got != local {
		t.Fatalf("expected local base path %q, got %q", local, got)
	}
	t.Setenv("K_SERVICE", "fudia-api-dev")
	if got := localWarigooBasePathFromEnv(); got != "" {
		t.Fatalf("expected empty local base path on Cloud Run, got %q", got)
	}
}

func TestLocalDeliverySendersRouteCatalogAndStock(t *testing.T) {
	ctx := context.Background()
	proc := &stubLocalDeliveryProcessor{}
	senders := map[string]asyncsignals.Sender{}
	registerLocalDeliverySenders(senders, proc)

	if err := senders["delivery_catalog"].Send(ctx, []asyncsignals.Signal{{
		Channel: "delivery_catalog", Scope: "pub-1", Payload: json.RawMessage(`{"publicationId":"pub-1"}`),
	}}); err != nil {
		t.Fatalf("delivery_catalog error: %v", err)
	}
	if err := senders["delivery_stock"].Send(ctx, []asyncsignals.Signal{{
		Channel: "delivery_stock", Scope: "pub-1", Payload: json.RawMessage(`{"publicationId":"pub-1","version":"7"}`),
	}}); err != nil {
		t.Fatalf("delivery_stock error: %v", err)
	}
	if err := senders["delivery_price"].Send(ctx, []asyncsignals.Signal{{
		Channel: "delivery_price", Scope: "pub-1", Payload: json.RawMessage(`{"publicationId":"pub-1","version":"9"}`),
	}}); err != nil {
		t.Fatalf("delivery_price error: %v", err)
	}
	if len(proc.publications) != 1 || proc.publications[0] != "pub-1" {
		t.Fatalf("unexpected publications: %+v", proc.publications)
	}
	if len(proc.stockTasks) != 1 || proc.stockTasks[0] != (domain.StockTask{PublicationID: "pub-1", Version: "7"}) {
		t.Fatalf("unexpected stock tasks: %+v", proc.stockTasks)
	}
	if len(proc.priceTasks) != 1 || proc.priceTasks[0] != (domain.PriceTask{PublicationID: "pub-1", Version: "9"}) {
		t.Fatalf("unexpected price tasks: %+v", proc.priceTasks)
	}

	proc.failNext = errors.New("warigoo offline")
	if err := senders["delivery_stock"].Send(ctx, []asyncsignals.Signal{{
		Channel: "delivery_stock", Scope: "pub-2", Payload: json.RawMessage(`{"publicationId":"pub-2","version":"8"}`),
	}}); err == nil {
		t.Fatal("expected error to propagate for signal retry")
	}
}
