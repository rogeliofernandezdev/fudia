package database

import (
	"context"
	"errors"
	"fmt"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/idempotency"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestOperationJournalConcurrencyRollbackAndIsolation(t *testing.T) {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("DATABASE_URL de PostgreSQL efímero no configurado")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	var s requestscope.Scope
	if err = pool.QueryRow(ctx, `INSERT INTO organizations(legal_name,trade_name,tax_id) VALUES('Hardening synthetic','Hardening synthetic',$1) RETURNING id::text,gen_random_uuid()::text,gen_random_uuid()::text`, fmt.Sprintf("%011d", time.Now().UnixNano()%100000000000)).Scan(&s.OrganizationID, &s.LocationID, &s.UserID); err != nil {
		t.Fatal(err)
	}
	defer pool.Exec(context.Background(), `DELETE FROM organizations WHERE id=$1`, s.OrganizationID)
	// A row in this test-only table represents the non-repeatable business effect.
	_, err = pool.Exec(ctx, `CREATE TABLE hardening_idempotency_effects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL REFERENCES organizations(id),value integer NOT NULL)`)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Exec(context.Background(), `DROP TABLE hardening_idempotency_effects`)
	type result struct{ ID string }
	work := NewUnitOfWork(pool)
	run := func(key string, value int, fail bool, scope requestscope.Scope) (string, error) {
		tx, err := idempotency.Begin[result](idempotency.WithKey(ctx, key), work, scope, "test.effect", value)
		if err != nil {
			return "", err
		}
		defer tx.Rollback(ctx)
		if tx.Replay {
			return tx.Result.ID, nil
		}
		var out result
		if err = ExecutorFor(tx.Context(), pool).QueryRow(tx.Context(), `INSERT INTO hardening_idempotency_effects(organization_id,value) VALUES($1,$2) RETURNING id::text`, scope.OrganizationID, value).Scan(&out.ID); err != nil {
			return "", err
		}
		if fail {
			return "", errors.New("simulated failure before commit")
		}
		return out.ID, tx.CommitResult(ctx, out)
	}
	const contenders = 50
	start := make(chan struct{})
	ids := make(chan string, contenders)
	failures := make(chan error, contenders)
	var wg sync.WaitGroup
	for range contenders {
		wg.Add(1)
		go func() { defer wg.Done(); <-start; id, e := run("same-attempt", 1, false, s); ids <- id; failures <- e }()
	}
	close(start)
	wg.Wait()
	close(ids)
	close(failures)
	for err := range failures {
		if err != nil {
			t.Fatal(err)
		}
	}
	unique := map[string]bool{}
	for id := range ids {
		unique[id] = true
	}
	if len(unique) != 1 {
		t.Fatalf("created %d effects", len(unique))
	}
	var code *apperror.Error
	if _, err = run("same-attempt", 2, false, s); !errors.As(err, &code) || code.Code != "idempotency_payload_conflict" {
		t.Fatalf("payload conflict: %v", err)
	}
	if _, err = run("failed-attempt", 3, true, s); err == nil {
		t.Fatal("expected simulated failure")
	}
	if _, err = run("failed-attempt", 3, false, s); err != nil {
		t.Fatal(err)
	}
	if _, err = run("new-partial-payment", 4, false, s); err != nil {
		t.Fatal(err)
	}
	var other requestscope.Scope = s
	if err = pool.QueryRow(ctx, `SELECT gen_random_uuid()::text`).Scan(&other.LocationID); err != nil {
		t.Fatal(err)
	}
	if _, err = run("same-attempt", 1, false, other); err != nil {
		t.Fatal(err)
	}
	// The same key and payload from another actor or another company is
	// another intent: it never returns someone else's result.
	original, err := run("same-attempt", 1, false, s)
	if err != nil {
		t.Fatal(err)
	}
	actor := s
	if err = pool.QueryRow(ctx, `SELECT gen_random_uuid()::text`).Scan(&actor.UserID); err != nil {
		t.Fatal(err)
	}
	if id, err := run("same-attempt", 1, false, actor); err != nil || id == original {
		t.Fatalf("another actor reused the result: %s %v", id, err)
	}
	company := s
	if err = pool.QueryRow(ctx, `INSERT INTO organizations(legal_name,trade_name,tax_id) VALUES('Hardening other','Hardening other',$1) RETURNING id::text`, fmt.Sprintf("%011d", (time.Now().UnixNano()+1)%100000000000)).Scan(&company.OrganizationID); err != nil {
		t.Fatal(err)
	}
	defer func() {
		pool.Exec(context.Background(), `DELETE FROM hardening_idempotency_effects WHERE organization_id=$1`, company.OrganizationID)
		pool.Exec(context.Background(), `DELETE FROM organizations WHERE id=$1`, company.OrganizationID)
	}()
	if id, err := run("same-attempt", 1, false, company); err != nil || id == original {
		t.Fatalf("another company reused the result: %s %v", id, err)
	}
	var count int
	if err = pool.QueryRow(ctx, `SELECT count(*) FROM hardening_idempotency_effects WHERE organization_id=$1`, company.OrganizationID).Scan(&count); err != nil || count != 1 {
		t.Fatalf("other company effects=%d err=%v", count, err)
	}
	if err = pool.QueryRow(ctx, `SELECT count(*) FROM hardening_idempotency_effects WHERE organization_id=$1`, s.OrganizationID).Scan(&count); err != nil || count != 5 {
		t.Fatalf("effects=%d err=%v", count, err)
	}
	// Claim/result and business effect disappear together on rollback.
	if err = pool.QueryRow(ctx, `SELECT count(*) FROM operation_requests WHERE organization_id=$1 AND result IS NULL`, s.OrganizationID).Scan(&count); err != nil || count != 0 {
		t.Fatalf("orphan claims=%d err=%v", count, err)
	}
	if err = pool.QueryRow(ctx, `SELECT count(*) FROM operation_requests WHERE organization_id=$1`, s.OrganizationID).Scan(&count); err != nil || count != 5 {
		t.Fatalf("journal=%d err=%v", count, err)
	}
}
