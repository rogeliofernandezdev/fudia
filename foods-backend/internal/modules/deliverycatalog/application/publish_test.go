package application

import (
	"bytes"
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	menu "github.com/foods-platform/foods-backend/internal/modules/menu/contracts"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/foods-platform/foods-backend/internal/platform/secretbox"
)

type publishRepo struct {
	credentialRepository
	saved      domain.Publication
	savedBatch []domain.Publication
	candidates []domain.CandidateRow
}

func (r *publishRepo) PutPublication(_ context.Context, _ requestscope.Scope, p domain.Publication) (domain.Publication, error) {
	p.ID = "00000000-0000-0000-0000-000000000099"
	p.Status = domain.Pending
	r.saved = p
	return p, nil
}

func (r *publishRepo) Publication(_ context.Context, id string) (domain.Publication, error) {
	for _, pub := range r.savedBatch {
		if pub.ID == id {
			return pub, nil
		}
	}
	return r.saved, nil
}

func (r *publishRepo) CandidatePageRows(_ context.Context, _ requestscope.Scope, filter domain.CandidateFilter, pageSize int) ([]domain.CandidateProductRow, bool, error) {
	items := make([]domain.CandidateProductRow, 0, len(r.candidates))
	for _, item := range r.candidates {
		items = append(items, domain.CandidateProductRow{CandidateRow: item, Destinations: []domain.CandidateDestinationRow{{ConnectionID: filter.ConnectionIDs[0], ProviderName: "WariGoo", PriceStepCents: 10}}})
	}
	return items, false, nil
}

func (r *publishRepo) PutPublications(_ context.Context, _ requestscope.Scope, _ string, items []domain.Publication) ([]domain.Publication, error) {
	out := make([]domain.Publication, len(items))
	for i, item := range items {
		item.ID = "00000000-0000-0000-0000-00000000010" + string(rune('0'+i))
		item.Status = domain.Pending
		out[i] = item
	}
	r.savedBatch = out
	return out, nil
}

type stubCatalog struct {
	item  menu.PublicMenuItem
	items []menu.PublicMenuItem
}

func (c stubCatalog) PublicMenu(_ context.Context, _ requestscope.Scope, _, productID string) ([]menu.PublicMenuItem, error) {
	if c.item.ProductID == productID {
		return []menu.PublicMenuItem{c.item}, nil
	}
	for _, item := range c.items {
		if item.ProductID == productID {
			return []menu.PublicMenuItem{item}, nil
		}
	}
	return nil, nil
}

func (c stubCatalog) PublicMenuByIDs(_ context.Context, _ requestscope.Scope, ids []string) ([]menu.PublicMenuItem, error) {
	wanted := map[string]bool{}
	for _, id := range ids {
		wanted[id] = true
	}
	out := []menu.PublicMenuItem{}
	if c.item.ProductID != "" && wanted[c.item.ProductID] {
		out = append(out, c.item)
	}
	for _, item := range c.items {
		if wanted[item.ProductID] {
			out = append(out, item)
		}
	}
	return out, nil
}

type captureProvider struct {
	pairingProvider
	published     *domain.Publication
	publishedList []domain.Publication
}

func (p *captureProvider) Publish(_ context.Context, pub domain.Publication) (bool, error) {
	copyPub := pub
	p.published = &copyPub
	p.publishedList = append(p.publishedList, copyPub)
	return false, nil
}

func TestPublishUsesCustomOrFudiaProductPrice(t *testing.T) {
	ctx := context.Background()
	keys, err := secretbox.New(1, map[int][]byte{1: bytes.Repeat([]byte{2}, 32)})
	if err != nil {
		t.Fatal(err)
	}
	const connectionID = "00000000-0000-0000-0000-000000000010"
	const productID = "00000000-0000-0000-0000-000000000020"
	repo := &publishRepo{
		credentialRepository: credentialRepository{
			link: domain.Connection{ID: connectionID, Provider: "warigoo", Active: true},
		},
	}
	catalog := stubCatalog{
		item: menu.PublicMenuItem{
			ProductID:   productID,
			Name:        "Risotto Italiano",
			Description: "Cremoso",
			Price:       "10.00",
			Status:      "available",
		},
	}
	capture := &captureProvider{}
	service := New(repo, catalog, testProviderRegistry{}, keys, func(_, _ string) Provider { return capture }, false)
	_, err = service.SaveProvider(ctx, domain.ProviderDraft{
		Provider: domain.Provider{Code: "warigoo", Name: "WariGoo", PriceStepCents: 10},
		Origin:   "https://warigoo.example", Enabled: true,
		OutboundToken: strings.Repeat("outbound-", 4),
		CallbackToken: strings.Repeat("callback-", 4),
	}, true)
	if err != nil {
		t.Fatal(err)
	}

	out, err := service.Publish(ctx, requestscope.Scope{OrganizationID: "org", LocationID: "loc"}, connectionID, productID, "")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if out.AppPrice != "10.00" || capture.published == nil || capture.published.AppPrice != "10.00" {
		t.Fatalf("expected Fudia product price 10.00 when appPrice omitted, got out=%+v sent=%+v", out, capture.published)
	}

	catalog.item.Price = "10.05"
	service.catalog = catalog
	out, err = service.Publish(ctx, requestscope.Scope{OrganizationID: "org", LocationID: "loc"}, connectionID, productID, "12.5")
	if err != nil {
		t.Fatalf("expected custom price to override Fudia price, got %v", err)
	}
	if out.AppPrice != "12.50" || capture.published == nil || capture.published.AppPrice != "12.50" {
		t.Fatalf("expected normalized custom price 12.50, got out=%+v sent=%+v", out, capture.published)
	}

	_, err = service.Publish(ctx, requestscope.Scope{OrganizationID: "org", LocationID: "loc"}, connectionID, productID, "10.05")
	var appErr *apperror.Error
	if !errors.As(err, &appErr) || appErr.Code != "invalid_delivery_price_step" {
		t.Fatalf("expected invalid_delivery_price_step for 10.05 with 10c step, got %v", err)
	}
}

func TestCandidatesAndPublishBatch(t *testing.T) {
	ctx := context.Background()
	keys, err := secretbox.New(1, map[int][]byte{1: bytes.Repeat([]byte{3}, 32)})
	if err != nil {
		t.Fatal(err)
	}
	const connectionID = "00000000-0000-0000-0000-000000000010"
	const validID1 = "00000000-0000-0000-0000-000000000021"
	const validID2 = "00000000-0000-0000-0000-000000000022"
	const comboID = "00000000-0000-0000-0000-000000000023"
	const customPriceID = "00000000-0000-0000-0000-000000000024"
	const badStepID = "00000000-0000-0000-0000-000000000025"
	repo := &publishRepo{
		credentialRepository: credentialRepository{
			link: domain.Connection{ID: connectionID, Provider: "warigoo", Active: true},
		},
		candidates: []domain.CandidateRow{
			{ProductID: validID1, Name: "Risotto Italiano", Price: "10.00", CategoryName: "Pastas"},
			{ProductID: comboID, Name: "Combo Dúo", Price: "25.00", IsCombo: true},
			{ProductID: customPriceID, Name: "Agua", Price: "2.05"},
		},
	}
	catalog := stubCatalog{
		items: []menu.PublicMenuItem{
			{ProductID: validID1, Name: "Risotto Italiano", Price: "10.00", Status: "available"},
			{ProductID: validID2, Name: "Lomo Saltado", Price: "28.50", Status: "low"},
			{ProductID: comboID, Name: "Combo Dúo", Price: "25.00", Status: "available", IsCombo: true},
			{ProductID: customPriceID, Name: "Agua", Price: "2.05", Status: "available"},
			{ProductID: badStepID, Name: "Refresco", Price: "3.00", Status: "available"},
		},
	}
	capture := &captureProvider{}
	service := New(repo, catalog, testProviderRegistry{}, keys, func(_, _ string) Provider { return capture }, false)
	_, err = service.SaveProvider(ctx, domain.ProviderDraft{
		Provider: domain.Provider{Code: "warigoo", Name: "WariGoo", PriceStepCents: 10},
		Origin:   "https://warigoo.example", Enabled: true,
		OutboundToken: strings.Repeat("outbound-", 4),
		CallbackToken: strings.Repeat("callback-", 4),
	}, true)
	if err != nil {
		t.Fatal(err)
	}

	candidates, err := service.CandidatePage(ctx, requestscope.Scope{OrganizationID: "org", LocationID: "loc"}, domain.CandidateFilter{ConnectionIDs: []string{connectionID}, Page: 1, Status: "all"})
	if err != nil {
		t.Fatalf("candidates error: %v", err)
	}
	if len(candidates.Items) != 3 || !candidates.Items[0].Destinations[0].Eligible || candidates.Items[1].Destinations[0].Eligible || !candidates.Items[2].Destinations[0].Eligible {
		t.Fatalf("unexpected candidates: %+v", candidates.Items)
	}

	result, err := service.PublishBatch(ctx, requestscope.Scope{OrganizationID: "org", LocationID: "loc"}, connectionID, []domain.BatchPublishItem{
		{ProductID: validID1, AppPrice: "12.00"},
		{ProductID: validID2},
		{ProductID: validID1, AppPrice: "99.00"},
		{ProductID: comboID, AppPrice: "30.00"},
		{ProductID: customPriceID, AppPrice: "3.50"},
		{ProductID: badStepID, AppPrice: "3.05"},
	})
	if err != nil {
		t.Fatalf("batch error: %v", err)
	}
	if len(result.Publications) != 3 || len(result.Skipped) != 2 {
		t.Fatalf("expected 3 published and 2 skipped, got %+v", result)
	}
	if len(capture.publishedList) != 3 || capture.publishedList[0].AppPrice != "12.00" || capture.publishedList[1].AppPrice != "28.50" || capture.publishedList[2].AppPrice != "3.50" {
		t.Fatalf("expected custom and fallback prices sent, got %+v", capture.publishedList)
	}
}

type stubBatchPriceRepo struct {
	queued []domain.BatchPriceItem
	known  map[string]domain.Publication
}

func (r *stubBatchPriceRepo) QueuePrice(context.Context, requestscope.Scope, string, string, string, int64) error {
	return nil
}
func (r *stubBatchPriceRepo) PriceWork(context.Context, string, int64) (domain.PriceWork, error) {
	return domain.PriceWork{}, domain.ErrNotFound
}
func (r *stubBatchPriceRepo) StartPriceAttempt(context.Context, string, int64, int64, int64) (bool, error) {
	return false, nil
}
func (r *stubBatchPriceRepo) RecordPriceAttempt(context.Context, string, int64, string, string) error {
	return nil
}
func (r *stubBatchPriceRepo) QueuePrices(_ context.Context, _ requestscope.Scope, _ string, items []domain.BatchPriceItem, _ int64) ([]domain.Publication, []domain.PriceTask, error) {
	r.queued = items
	updated := make([]domain.Publication, 0, len(items))
	tasks := make([]domain.PriceTask, 0, len(items))
	for _, item := range items {
		pub, ok := r.known[item.PublicationID]
		if !ok {
			continue
		}
		pub.PendingAppPrice = item.AppPrice
		pub.PriceSyncStatus = "pending"
		updated = append(updated, pub)
		tasks = append(tasks, domain.PriceTask{PublicationID: pub.ID, Version: "1"})
	}
	return updated, tasks, nil
}

func TestUpdatePricesBatch(t *testing.T) {
	ctx := context.Background()
	keys, err := secretbox.New(1, map[int][]byte{1: bytes.Repeat([]byte{4}, 32)})
	if err != nil {
		t.Fatal(err)
	}
	const connectionID = "00000000-0000-0000-0000-000000000010"
	const pubID1 = "00000000-0000-0000-0000-000000000031"
	const pubID2 = "00000000-0000-0000-0000-000000000032"
	const pubIDMissing = "00000000-0000-0000-0000-000000000033"
	repo := &publishRepo{
		credentialRepository: credentialRepository{
			link: domain.Connection{
				ID: connectionID, Provider: "warigoo", Active: true,
				Verification: &domain.Verification{
					Level:    "declared",
					Contract: &domain.Capabilities{Version: "1.0.0", Operations: []string{domain.CapabilityPrice}},
				},
			},
		},
	}
	priceRepo := &stubBatchPriceRepo{
		known: map[string]domain.Publication{
			pubID1: {ID: pubID1, ConnectionID: connectionID, ProductID: "00000000-0000-0000-0000-000000000021", AppPrice: "55.00", Status: domain.Published},
		},
	}
	service := New(repo, stubCatalog{}, testProviderRegistry{}, keys, func(_, _ string) Provider { return &captureProvider{} }, true).WithPrices(priceRepo)
	_, err = service.SaveProvider(ctx, domain.ProviderDraft{
		Provider: domain.Provider{Code: "warigoo", Name: "WariGoo", PriceStepCents: 10},
		Origin:   "https://warigoo.example", Enabled: true,
		OutboundToken: strings.Repeat("outbound-", 4),
		CallbackToken: strings.Repeat("callback-", 4),
	}, true)
	if err != nil {
		t.Fatal(err)
	}

	out, err := service.UpdatePricesBatch(ctx, requestscope.Scope{OrganizationID: "org", LocationID: "loc"}, connectionID, []domain.BatchPriceItem{
		{PublicationID: pubID1, AppPrice: "62.5"},
		{PublicationID: pubID2, AppPrice: "62.05"},
		{PublicationID: pubIDMissing, AppPrice: "65.00"},
	})
	if err != nil {
		t.Fatalf("unexpected batch price error: %v", err)
	}
	if len(out.Updated) != 1 || out.Updated[0].PendingAppPrice != "62.50" || len(out.Skipped) != 2 {
		t.Fatalf("unexpected batch price result: %+v", out)
	}
}
