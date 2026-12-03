package application

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/reporting/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
)

type capacityWork struct {
	begins   atomic.Int32
	beginErr error
	rollback chan error
}

func (w *capacityWork) Begin(ctx context.Context, _ unitofwork.Options) (unitofwork.Transaction, error) {
	w.begins.Add(1)
	if w.beginErr != nil {
		return nil, w.beginErr
	}
	return &capacityTransaction{ctx: ctx, rollback: w.rollback}, nil
}

type capacityTransaction struct {
	ctx      context.Context
	rollback chan error
}

func (t *capacityTransaction) Context() context.Context   { return t.ctx }
func (*capacityTransaction) Commit(context.Context) error { return nil }
func (t *capacityTransaction) Rollback(ctx context.Context) error {
	if t.rollback != nil {
		t.rollback <- ctx.Err()
	}
	return nil
}

type capacityReports struct {
	stubReportsRepo
	inspect func(context.Context) error
}

func (r *capacityReports) ReportCapabilities(ctx context.Context, _ requestscope.Scope) (domain.ReportCapabilities, error) {
	return domain.ReportCapabilities{}, r.inspect(ctx)
}

func TestReportsLimitTransactionsBeforeAcquiringPoolConnections(t *testing.T) {
	entered := make(chan struct{}, 2)
	release := make(chan struct{})
	finished := make(chan error, 2)
	var active, peak atomic.Int32
	work := &capacityWork{}
	repo := &capacityReports{inspect: func(ctx context.Context) error {
		n := active.Add(1)
		defer active.Add(-1)
		for old := peak.Load(); n > old && !peak.CompareAndSwap(old, n); old = peak.Load() {
		}
		entered <- struct{}{}
		select {
		case <-release:
			return errors.New("fixture finished")
		case <-ctx.Done():
			return ctx.Err()
		}
	}}
	svc := New(nil, work, nil).WithReports(repo).WithReportConcurrency(2)
	for range 2 {
		go func() {
			_, err := svc.Report(context.Background(), requestscope.Scope{}, "sales", "2026-11-01", "2026-11-02", "")
			finished <- err
		}()
	}
	for range 2 {
		select {
		case <-entered:
		case <-time.After(5 * time.Second):
			close(release)
			t.Fatal("reports did not start")
		}
	}
	queued, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_, err := svc.Report(queued, requestscope.Scope{}, "sales", "2026-11-01", "2026-11-02", "")
	var problem *apperror.Error
	if !errors.As(err, &problem) || problem.Code != "reports_busy" || work.begins.Load() != 2 || peak.Load() != 2 {
		close(release)
		t.Fatalf("busy request must not reserve a connection: err=%v begins=%d peak=%d", err, work.begins.Load(), peak.Load())
	}
	canceled, stop := context.WithCancel(context.Background())
	stop()
	_, err = svc.Report(canceled, requestscope.Scope{}, "sales", "2026-11-01", "2026-11-02", "")
	if !errors.Is(err, context.Canceled) || work.begins.Load() != 2 {
		close(release)
		t.Fatalf("canceled queue entry reserved a connection: %v", err)
	}
	close(release)
	<-finished
	<-finished
	_, err = svc.Report(context.Background(), requestscope.Scope{}, "sales", "2026-11-01", "2026-11-02", "")
	if work.begins.Load() != 3 || !errors.As(err, &problem) || problem.Code == "reports_busy" {
		t.Fatalf("failed reports did not release capacity: %v", err)
	}
}

func TestReportBoundsExecutionAndRollsBackAfterRequestCancellation(t *testing.T) {
	parent, cancel := context.WithCancel(context.Background())
	defer cancel()
	work := &capacityWork{rollback: make(chan error, 1)}
	bounded := false
	repo := &capacityReports{inspect: func(ctx context.Context) error {
		deadline, ok := ctx.Deadline()
		bounded = ok && time.Until(deadline) <= 10*time.Second
		cancel()
		return ctx.Err()
	}}
	_, err := New(nil, work, nil).WithReports(repo).Report(parent, requestscope.Scope{}, "sales", "2026-11-01", "2026-11-02", "")
	if err == nil || !bounded {
		t.Fatalf("execution lacks a bounded deadline: %v", err)
	}
	if cleanupErr := <-work.rollback; cleanupErr != nil {
		t.Fatalf("rollback inherited a canceled request: %v", cleanupErr)
	}
}

func TestReportBeginFailureDoesNotLeakCapacity(t *testing.T) {
	work := &capacityWork{beginErr: errors.New("pool unavailable")}
	svc := New(nil, work, nil).WithReports(&stubReportsRepo{}).WithReportConcurrency(1)
	for range 2 {
		_, err := svc.Report(context.Background(), requestscope.Scope{}, "sales", "2026-11-01", "2026-11-02", "")
		if err == nil {
			t.Fatal("expected begin failure")
		}
	}
	if work.begins.Load() != 2 {
		t.Fatal("failed begin retained its report slot")
	}
}
