package main

import (
	"context"
	"strings"
	"testing"

	reportapp "github.com/foods-platform/foods-backend/internal/modules/reporting/application"
	reportpg "github.com/foods-platform/foods-backend/internal/modules/reporting/infrastructure/postgres"
	"github.com/foods-platform/foods-backend/internal/platform/livestate"
)

func TestLiveProjectionRemainsDiagnosableAfterTasksAckAndRepairsWithFencing(t *testing.T) {
	db, scope := liveFixture(t)
	ctx := context.Background()
	registry := &livestate.Registry{DB: db}
	model, err := registry.Register(ctx, livestate.Admission{Scope: scope, SessionHash: []byte(strings.Repeat("q", 32))}, "/v1/admin/orders", []string{"orders"}, []byte(`{"items":[]}`))
	if err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(ctx, `SELECT dirty_revision FROM live_read_models WHERE id=$1`, model.ID).Scan(&model.DirtyRevision); err != nil {
		t.Fatal(err)
	}
	if err = registry.Acknowledge(ctx, []livestate.Model{model}); err != nil {
		t.Fatal(err)
	}
	var dirty bool
	if err = db.QueryRow(ctx, `SELECT dirty_since IS NOT NULL FROM live_read_models WHERE id=$1`, model.ID).Scan(&dirty); err != nil || dirty {
		t.Fatalf("initial publication not acknowledged: %v %v", dirty, err)
	}
	// A rolled back mutation cannot make a source dirty.
	tx, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	_, err = tx.Exec(ctx, `SELECT emit_live_change($1)`, scope.OrganizationID+":"+scope.LocationID+":orders")
	if err != nil {
		t.Fatal(err)
	}
	if err = tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(ctx, `SELECT dirty_since IS NOT NULL FROM live_read_models WHERE id=$1`, model.ID).Scan(&dirty); err != nil || dirty {
		t.Fatal("rollback leaked dirty state", err)
	}
	_, err = db.Exec(ctx, `SELECT emit_live_change($1)`, scope.OrganizationID+":"+scope.LocationID+":orders")
	if err != nil {
		t.Fatal(err)
	}
	// The queue accepted its wakeup. Removing the SQL signal must not hide a
	// projection that is still waiting for the downstream Firestore commit.
	_, err = db.Exec(ctx, `DELETE FROM async_signals WHERE channel='firestore' AND (payload->>'organization'=$1 OR payload->>'initial'=$2)`, scope.OrganizationID, model.ID)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(ctx, `UPDATE live_read_models SET dirty_since=now()-interval '3 minutes' WHERE id=$1`, model.ID)
	if err != nil {
		t.Fatal(err)
	}
	reports := reportapp.NewOperationalReports(reportpg.New(db))
	snapshot, err := (operationalConditions{db: db, reports: reports}).Snapshot(ctx)
	if err != nil || snapshot.LiveProjectionOldestAgeSeconds < 179 {
		t.Fatalf("downstream delay hidden after queue ACK: %+v %v", snapshot, err)
	}
	if err = registry.RequeueStalled(ctx); err != nil {
		t.Fatal(err)
	}
	var before, after int64
	if err = db.QueryRow(ctx, `SELECT revision FROM async_signals WHERE scope='initial:'||$1`, model.ID).Scan(&before); err != nil {
		t.Fatal(err)
	}
	if err = registry.RequeueStalled(ctx); err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(ctx, `SELECT revision FROM async_signals WHERE scope='initial:'||$1`, model.ID).Scan(&after); err != nil || before != after {
		t.Fatal("repair bypassed its persisted cooldown", err)
	}
	if err = db.QueryRow(ctx, `SELECT dirty_revision FROM live_read_models WHERE id=$1`, model.ID).Scan(&model.DirtyRevision); err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(ctx, `SELECT emit_live_change($1)`, scope.OrganizationID+":"+scope.LocationID+":orders")
	if err != nil {
		t.Fatal(err)
	}
	if err = registry.Acknowledge(ctx, []livestate.Model{model}); err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(ctx, `SELECT dirty_since IS NOT NULL FROM live_read_models WHERE id=$1`, model.ID).Scan(&dirty); err != nil || !dirty {
		t.Fatal("old publication cleared a newer mutation", err)
	}
	if err = db.QueryRow(ctx, `SELECT dirty_revision FROM live_read_models WHERE id=$1`, model.ID).Scan(&model.DirtyRevision); err != nil {
		t.Fatal(err)
	}
	if err = registry.Acknowledge(ctx, []livestate.Model{model}); err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(ctx, `SELECT dirty_since IS NOT NULL FROM live_read_models WHERE id=$1`, model.ID).Scan(&dirty); err != nil || dirty {
		t.Fatal("confirmed current publication remained dirty", err)
	}
}

func TestLiveProjectionDirtyMarkersRespectScopeAndExpiredSources(t *testing.T) {
	db, a := liveFixture(t)
	_, b := liveFixture(t)
	ctx := context.Background()
	registry := &livestate.Registry{DB: db}
	model, err := registry.Register(ctx, livestate.Admission{Scope: b, SessionHash: []byte(strings.Repeat("x", 32))}, "/v1/admin/orders", []string{"orders"}, []byte(`{"items":[]}`))
	if err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(ctx, `SELECT dirty_revision FROM live_read_models WHERE id=$1`, model.ID).Scan(&model.DirtyRevision); err != nil {
		t.Fatal(err)
	}
	if err = registry.Acknowledge(ctx, []livestate.Model{model}); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, `SELECT emit_live_change($1)`, a.OrganizationID+":"+a.LocationID+":orders"); err != nil {
		t.Fatal(err)
	}
	var dirty bool
	if err = db.QueryRow(ctx, `SELECT dirty_since IS NOT NULL FROM live_read_models WHERE id=$1`, model.ID).Scan(&dirty); err != nil || dirty {
		t.Fatal("another company dirtied this source", err)
	}
	_, err = db.Exec(ctx, `UPDATE live_read_models SET expires_at=now()-interval '1 second',dirty_since=now()-interval '3 minutes' WHERE id=$1`, model.ID)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(ctx, `DELETE FROM async_signals WHERE scope='initial:'||$1`, model.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err = registry.RequeueStalled(ctx); err != nil {
		t.Fatal(err)
	}
	var queued bool
	if err = db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM async_signals WHERE scope='initial:'||$1)`, model.ID).Scan(&queued); err != nil || queued {
		t.Fatal("an expired source was requeued", err)
	}
}
