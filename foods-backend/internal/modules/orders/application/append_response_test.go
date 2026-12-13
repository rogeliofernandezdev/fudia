package application

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/orders/domain"
	"github.com/foods-platform/foods-backend/internal/platform/idempotency"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
)

// Once committed, the connection may be unavailable. A successful append must
// still return the complete snapshot saved for replay, without another DB read.
type appendResponseWork struct {
	ctx       context.Context
	committed bool
	saved     json.RawMessage
}

func (w *appendResponseWork) Begin(ctx context.Context, _ unitofwork.Options) (unitofwork.Transaction, error) {
	w.ctx = ctx
	return w, nil
}
func (w *appendResponseWork) Context() context.Context { return w.ctx }
func (w *appendResponseWork) Commit(context.Context) error {
	w.committed = true
	return nil
}
func (*appendResponseWork) Rollback(context.Context) error { return nil }
func (w *appendResponseWork) ClaimOperation(context.Context, idempotency.Identity) (json.RawMessage, bool, error) {
	return w.saved, len(w.saved) > 0, nil
}
func (w *appendResponseWork) SaveOperation(_ context.Context, _ idempotency.Identity, result json.RawMessage) error {
	w.saved = append(json.RawMessage(nil), result...)
	return nil
}

type appendResponseRepo struct {
	OrderRepository
	work     *appendResponseWork
	snapshot domain.Order
	reads    int
	writes   int
}

func (r *appendResponseRepo) LockServiceOrder(context.Context, scope, string) (domain.Order, error) {
	return domain.Order{ID: "order", Channel: "salon", Status: "confirmado"}, nil
}
func (r *appendResponseRepo) LockAppendState(ctx context.Context, s scope, id string, _ AppendInput) (AppendState, error) {
	o, err := r.LockServiceOrder(ctx, s, id)
	return AppendState{Order: o, HasRounds: true}, err
}
func (*appendResponseRepo) AppendAlreadyExists(context.Context, scope, domain.Order, AppendInput) (bool, error) {
	return false, nil
}
func (*appendResponseRepo) AccountPaid(context.Context, scope, domain.Order) (bool, error) {
	return false, nil
}
func (*appendResponseRepo) HasKitchenRounds(context.Context, scope, string) (bool, error) {
	return true, nil
}
func (*appendResponseRepo) CreateKitchenRound(context.Context, scope, string, string, string) (string, int, error) {
	return "round", 2, nil
}
func (*appendResponseRepo) CreateAppendRound(context.Context, scope, string, AppendInput) (string, error) {
	return "round", nil
}
func (*appendResponseRepo) OrderProducts(context.Context, scope, []string) (map[string]domain.OrderProductSnapshot, error) {
	return map[string]domain.OrderProductSnapshot{"product": {Name: "Lomo saltado", Price: 25, Available: true}}, nil
}
func (*appendResponseRepo) ReopenForAppend(context.Context, scope, domain.Order) (int64, error) {
	return 1, nil
}
func (r *appendResponseRepo) InsertItems(context.Context, scope, string, string, []domain.PreparedOrderItem) error {
	r.writes++
	return nil
}
func (r *appendResponseRepo) InsertAppendItems(ctx context.Context, s scope, id, round string, items []domain.PreparedOrderItem) error {
	return r.InsertItems(ctx, s, id, round, items)
}
func (r *appendResponseRepo) AppendDetail(ctx context.Context, s scope, id string, _ float64) (domain.Order, float64, error) {
	return r.Detail(ctx, s, id)
}
func (*appendResponseRepo) AddOrderTotal(context.Context, scope, domain.Order, float64) (int64, error) {
	return 1, nil
}
func (*appendResponseRepo) SyncServiceStatus(context.Context, scope, string) error { return nil }
func (r *appendResponseRepo) Detail(context.Context, scope, string) (domain.Order, float64, error) {
	r.reads++
	if r.work.committed {
		return domain.Order{}, 0, errors.New("connection unavailable after commit")
	}
	return r.snapshot, 10, nil
}

type appendResponseStock struct{ OrderStock }

func (appendResponseStock) ApplyOrderQuantityDelta(context.Context, scope, string, map[string]float64, string) error {
	return nil
}
func (appendResponseStock) DesiredRecipeUsage(context.Context, scope, map[string]float64) (map[string]float64, error) {
	return nil, nil
}
func (appendResponseStock) ApplyRecipeUsageDelta(context.Context, scope, string, map[string]float64) error {
	return nil
}
func (appendResponseStock) CaptureOrderCosts(context.Context, scope, string) error { return nil }

func TestAppendReturnsCompleteCommittedResponseWithoutPostCommitRead(t *testing.T) {
	work := &appendResponseWork{}
	repo := &appendResponseRepo{work: work, snapshot: domain.Order{
		ID: "order", Channel: "salon", Status: "confirmado", Version: "42", Total: "55.00", Subtotal: "55.00",
		Items: []domain.OrderItem{
			{ID: "previous", Name: "Caldo de gallina", Qty: "1", UnitPrice: "30.00"},
			{ID: "added", ProductID: "product", Name: "Lomo saltado", Qty: "1", UnitPrice: "25.00"},
		},
		ServiceItems: []domain.OrderServiceItem{
			{ID: "service-added", OrderItemID: "added", Destination: "kitchen", Status: "confirmado"},
		},
	}}
	service := New(repo, work, &stationAudit{}, appendResponseStock{})
	ctx := idempotency.WithKey(context.Background(), "append-attempt")
	input := AppendInput{RequestKey: "append-attempt", Items: []domain.OrderItemInput{{ProductID: "product", Qty: 1}}}
	result, err := service.AppendItems(ctx, scope{}, "order", input)
	if err != nil {
		t.Fatalf("committed append must succeed even if a later read would fail: %v", err)
	}
	if !work.committed || repo.reads != 1 || repo.writes != 1 {
		t.Fatalf("committed=%t detail reads=%d writes=%d, want true/1/1", work.committed, repo.reads, repo.writes)
	}
	if result.Version != "42" || len(result.Items) != 2 || len(result.ServiceItems) != 1 || result.ItemCount != 2 || result.Total != "55.00" || result.PaidAmount != "10.00" || result.RemainingAmount != "45.00" {
		t.Fatalf("incomplete confirmed response: %+v", result)
	}
	var saved domain.Order
	if err := json.Unmarshal(work.saved, &saved); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(result, saved) {
		t.Fatal("first response must match the snapshot saved for idempotent replay")
	}
	replay, err := service.AppendItems(ctx, scope{}, "order", input)
	if err != nil || !reflect.DeepEqual(replay, result) || repo.reads != 1 || repo.writes != 1 {
		t.Fatalf("replay must return the same complete response without reads or writes: err=%v reads=%d writes=%d", err, repo.reads, repo.writes)
	}
}
