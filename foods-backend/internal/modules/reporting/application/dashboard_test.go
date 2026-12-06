package application

import (
	"context"
	"errors"
	"github.com/foods-platform/foods-backend/internal/modules/reporting/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
	"testing"
)

type reportTx struct {
	ctx                   context.Context
	committed, rolledBack bool
}

func (t *reportTx) Context() context.Context       { return t.ctx }
func (t *reportTx) Commit(context.Context) error   { t.committed = true; return nil }
func (t *reportTx) Rollback(context.Context) error { t.rolledBack = true; return nil }

type reportWork struct {
	tx      *reportTx
	options unitofwork.Options
}

func (w *reportWork) Begin(ctx context.Context, options unitofwork.Options) (unitofwork.Transaction, error) {
	w.options = options
	return w.tx, nil
}

type reportAuthorization struct {
	visible bool
	err     error
}

func (a reportAuthorization) CashExpectedVisible(context.Context, requestscope.Scope) (bool, error) {
	return a.visible, a.err
}

type reportRepo struct {
	ctx     context.Context
	visible bool
	err     error
	top     []map[string]any
}

func (r *reportRepo) Dashboard(ctx context.Context, s requestscope.Scope, period domain.DashboardPeriod, visible bool, labels map[string]string) (domain.Dashboard, error) {
	r.ctx = ctx
	r.visible = visible
	return domain.Dashboard{TopProducts: r.top}, r.err
}

type reportPhotos struct {
	ids       []string
	committed bool
	tx        *reportTx
	err       error
}

func (p *reportPhotos) ProductPhotos(_ context.Context, _ requestscope.Scope, ids []string) (map[string]string, error) {
	p.ids, p.committed = ids, p.tx.committed
	return map[string]string{"p1": "https://signed/p1-medium"}, p.err
}

func TestDashboardSignsBestSellerPhotosAfterTheSnapshot(t *testing.T) {
	text := func(value string) *string { return &value }
	for _, failed := range []bool{false, true} {
		tx := &reportTx{ctx: context.Background()}
		stored := text("/uploads/products/p2.jpg")
		repo := &reportRepo{top: []map[string]any{
			{"name": "Ceviche", "productId": text("p1"), "imageUrl": (*string)(nil)},
			{"name": "Lomo", "productId": text("p2"), "imageUrl": stored},
			{"name": "Plato libre", "productId": (*string)(nil), "imageUrl": (*string)(nil)},
		}}
		photos := &reportPhotos{tx: tx}
		if failed {
			photos.err = errors.New("storage unavailable")
		}
		out, err := New(repo, &reportWork{tx: tx}, reportAuthorization{}).WithProductPhotos(photos).Dashboard(context.Background(), requestscope.Scope{}, "today")
		if err != nil {
			t.Fatal("a photo outage must not fail the dashboard:", err)
		}
		if !photos.committed {
			t.Fatal("photos were signed inside the read-only snapshot")
		}
		if len(photos.ids) != 2 || photos.ids[0] != "p1" || photos.ids[1] != "p2" {
			t.Fatalf("unexpected product ids: %v", photos.ids)
		}
		if url, _ := out.TopProducts[0]["imageUrl"].(*string); url == nil || *url != "https://signed/p1-medium" {
			t.Fatal("signed photo was not attached")
		}
		if url, _ := out.TopProducts[1]["imageUrl"].(*string); url != stored {
			t.Fatal("a product without a signed photo must keep its stored URL")
		}
		if url, _ := out.TopProducts[2]["imageUrl"].(*string); url != nil {
			t.Fatal("a row without product must not get a photo")
		}
	}
}
func TestDashboardKeepsSnapshotAndFailsClosedForCash(t *testing.T) {
	for _, failed := range []bool{false, true} {
		tx := &reportTx{ctx: context.WithValue(context.Background(), struct{}{}, "snapshot")}
		work := &reportWork{tx: tx}
		repo := &reportRepo{}
		authorization := reportAuthorization{visible: true}
		if failed {
			authorization.err = errors.New("permission read failed")
		}
		_, err := New(repo, work, authorization).Dashboard(context.Background(), requestscope.Scope{}, "7d")
		if err != nil {
			t.Fatal(err)
		}
		if repo.ctx != tx.ctx || !work.options.ReadOnly || !work.options.RepeatableRead {
			t.Fatal("report escaped its read-only snapshot")
		}
		if repo.visible == failed {
			t.Fatal("unexpected cash visibility")
		}
		if !tx.committed || !tx.rolledBack {
			t.Fatal("snapshot was not finalized")
		}
	}
}
func TestDashboardRollsBackFailedProjection(t *testing.T) {
	tx := &reportTx{ctx: context.Background()}
	work := &reportWork{tx: tx}
	repo := &reportRepo{err: &ReportError{Stage: Hourly, Cause: errors.New("query failed")}}
	_, err := New(repo, work, reportAuthorization{}).Dashboard(context.Background(), requestscope.Scope{}, "today")
	var problem *apperror.Error
	if !errors.As(err, &problem) || problem.Code != "dashboard_unavailable" || problem.Message != "No pudimos cargar las ventas por hora." {
		t.Fatalf("unexpected error: %v", err)
	}
	if tx.committed || !tx.rolledBack {
		t.Fatal("failed report transaction leaked")
	}
}
func TestDashboardRejectsPeriodBeforeRepositories(t *testing.T) {
	_, err := New(nil, nil, nil).Dashboard(context.Background(), requestscope.Scope{}, "invalid")
	var problem *apperror.Error
	if !errors.As(err, &problem) || problem.Code != "invalid_period" {
		t.Fatalf("unexpected error: %v", err)
	}
}
