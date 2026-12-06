package application

import (
	"context"
	"fmt"
	"sync/atomic"
	"testing"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/menu/domain"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
)

type comboReadKey struct{}
type comboReadWork struct{ committed atomic.Bool }
type comboReadTx struct {
	ctx  context.Context
	work *comboReadWork
}

func (w *comboReadWork) Begin(ctx context.Context, o unitofwork.Options) (unitofwork.Transaction, error) {
	if !o.ReadOnly || !o.RepeatableRead {
		panic("combo read must share a repeatable read-only snapshot")
	}
	return &comboReadTx{context.WithValue(ctx, comboReadKey{}, true), w}, nil
}
func (t *comboReadTx) Context() context.Context       { return t.ctx }
func (t *comboReadTx) Commit(context.Context) error   { t.work.committed.Store(true); return nil }
func (t *comboReadTx) Rollback(context.Context) error { return nil }

type comboBatchRepo struct {
	CatalogRepository
	t                                                         *testing.T
	batchReads, availabilityReads, moduleReads, capacityReads int
}

func (r *comboBatchRepo) BusinessDate(ctx context.Context, _ scope) (time.Time, error) {
	if ctx.Value(comboReadKey{}) != true {
		r.t.Fatal("read escaped shared transaction")
	}
	return time.Now(), nil
}
func (r *comboBatchRepo) OrderComboDetails(_ context.Context, _ scope, ids []string, _ time.Time) (map[string]OrderComboSnapshot, error) {
	r.batchReads++
	out := map[string]OrderComboSnapshot{}
	for _, id := range ids {
		options := []domain.OrderComboOption{}
		for i := 0; i < 120; i++ {
			options = append(options, domain.OrderComboOption{ProductID: fmt.Sprint(i), Available: true})
		}
		out[id] = OrderComboSnapshot{domain.OrderCombo{ID: id, Groups: []domain.OrderComboGroup{{Options: options}}}, true}
	}
	return out, nil
}
func (r *comboBatchRepo) Availability(_ context.Context, _ scope, f CatalogFilter, _ time.Time, _ bool) ([]domain.AvailabilitySnapshot, int, error) {
	r.availabilityReads++
	if len(f.ProductIDs) != 120 || f.Size != 120 {
		r.t.Fatalf("shared options split or truncated: %+v", f)
	}
	out := []domain.AvailabilitySnapshot{}
	for _, id := range f.ProductIDs {
		out = append(out, domain.AvailabilitySnapshot{Item: domain.AvailabilityItem{ProductID: id, QuantityControl: "none"}, ScheduleAvailable: true, ManualStatus: "available"})
	}
	return out, len(out), nil
}
func (r *comboBatchRepo) RecipeModules(context.Context, scope) (bool, bool, error) {
	r.moduleReads++
	return true, true, nil
}
func (r *comboBatchRepo) RecipeCapacities(context.Context, scope, []string) (map[string]domain.RecipeCapacity, error) {
	r.capacityReads++
	return nil, nil
}

type comboBatchImages struct {
	ImageRepository
	t     *testing.T
	work  *comboReadWork
	reads int
}

func (r *comboBatchImages) ForProducts(ctx context.Context, _ scope, ids []string) (map[string]domain.ImageRecord, error) {
	r.reads++
	if ctx.Value(comboReadKey{}) != true || r.work.committed.Load() {
		r.t.Fatal("image metadata must share the SQL snapshot")
	}
	out := map[string]domain.ImageRecord{}
	for _, id := range ids {
		out[id] = domain.ImageRecord{ID: id, Status: "READY"}
	}
	return out, nil
}

type comboBatchStorage struct {
	ImageUploadStorage
	t      *testing.T
	work   *comboReadWork
	signed atomic.Int64
}

func (s *comboBatchStorage) ReadURL(ctx context.Context, key string, _ int64) (string, time.Time, error) {
	if !s.work.committed.Load() || ctx.Value(comboReadKey{}) != nil {
		s.t.Error("remote signing retained a SQL transaction")
	}
	s.signed.Add(1)
	return key, time.Now().Add(time.Hour), nil
}

func TestComboDetailsShareAllReadsAndReleaseTransactionBeforeSigning(t *testing.T) {
	repo := &comboBatchRepo{t: t}
	work := &comboReadWork{}
	images := &comboBatchImages{t: t, work: work}
	storage := &comboBatchStorage{t: t, work: work}
	catalog := NewCatalog(repo, work, nil, nil).WithProductImages(NewProductImages(images, storage))
	out, err := catalog.OrderComboDetails(context.Background(), scope{}, []string{"second", "first"})
	if err != nil {
		t.Fatal(err)
	}
	if len(out) != 2 || out[0].ID != "second" || out[1].ID != "first" || len(out[0].Groups[0].Options) != 120 {
		t.Fatalf("order or shared components lost: %+v", out)
	}
	if repo.batchReads != 1 || repo.availabilityReads != 1 || repo.moduleReads != 1 || repo.capacityReads != 1 || images.reads != 1 || storage.signed.Load() != 2 {
		t.Fatalf("reads multiplied by menu: repo=%+v images=%d signatures=%d", repo, images.reads, storage.signed.Load())
	}
}
