package httpapi

import (
	"context"
	"errors"
	"testing"

	einvoicingapp "github.com/foods-platform/foods-backend/internal/modules/einvoicing/application"
	einvoicingpg "github.com/foods-platform/foods-backend/internal/modules/einvoicing/infrastructure/postgres"
	"github.com/foods-platform/foods-backend/internal/modules/einvoicing/ports"
)

func TestFiscalLeaseFencingAndRetrySchedule(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	ctx := context.Background()
	repo := einvoicingpg.New(pool)
	var orderID, documentID string
	t.Cleanup(func() { pool.Exec(ctx, `DELETE FROM fiscal_documents WHERE organization_id=$1`, s.OrganizationID) })
	if err := pool.QueryRow(ctx, `INSERT INTO orders(organization_id,location_id,channel,status,subtotal,total) VALUES($1,$2,'mostrador','listo',10,10) RETURNING id`, s.OrganizationID, s.LocationID).Scan(&orderID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO fiscal_documents(organization_id,location_id,fiscal_profile_id,order_id,country_code,document_type,series,number,issue_date,currency,net_total,tax_total,total,provider,environment,next_attempt_at)
 SELECT $1,$2,l.fiscal_profile_id,$3,'PE','receipt','B999',1,current_date,'PEN',10,0,10,'fake','test',now()+interval '1 day' FROM locations l WHERE l.id=$2 RETURNING id`, s.OrganizationID, s.LocationID, orderID).Scan(&documentID); err != nil {
		t.Fatal(err)
	}
	if _, ok, err := repo.ClaimDocument(ctx, documentID); err != nil || ok {
		t.Fatalf("early claim: %v %v", ok, err)
	}
	if _, err := pool.Exec(ctx, `UPDATE fiscal_documents SET next_attempt_at=now() WHERE id=$1`, documentID); err != nil {
		t.Fatal(err)
	}
	first, ok, err := repo.ClaimDocument(ctx, documentID)
	if err != nil || !ok || first.ProcessingToken == "" {
		t.Fatalf("claim: %v %v", ok, err)
	}
	if _, ok, err := repo.ClaimDocument(ctx, documentID); err != nil || ok {
		t.Fatalf("lease claimed twice: %v %v", ok, err)
	}
	if _, err := pool.Exec(ctx, `UPDATE fiscal_documents SET locked_until=now()-interval '1 second' WHERE id=$1`, documentID); err != nil {
		t.Fatal(err)
	}
	second, ok, err := repo.ClaimDocument(ctx, documentID)
	if err != nil || !ok || second.ProcessingToken == first.ProcessingToken {
		t.Fatalf("lease recovery: %v %v", ok, err)
	}
	if err := repo.FailDocument(ctx, documentID, first.ProcessingToken, "stale", 1); !errors.Is(err, einvoicingapp.ErrLeaseLost) {
		t.Fatalf("stale failure: %v", err)
	}
	if err := repo.CompleteDocument(ctx, documentID, first.ProcessingToken, ports.Result{Status: "ACCEPTED"}); !errors.Is(err, einvoicingapp.ErrLeaseLost) {
		t.Fatalf("stale completion: %v", err)
	}
	if err := repo.SaveFiles(ctx, s.OrganizationID, documentID, first.ProcessingToken, "stale", nil); !errors.Is(err, einvoicingapp.ErrLeaseLost) {
		t.Fatalf("stale artifact: %v", err)
	}
	if err := repo.FailDocument(ctx, documentID, second.ProcessingToken, "synthetic retry", 1); err != nil {
		t.Fatal(err)
	}
	if _, ok, err := repo.ClaimDocument(ctx, documentID); err != nil || ok {
		t.Fatalf("backoff ignored: %v %v", ok, err)
	}
	if _, err := pool.Exec(ctx, `UPDATE fiscal_documents SET attempts=max_attempts,next_attempt_at=now() WHERE id=$1`, documentID); err != nil {
		t.Fatal(err)
	}
	if _, ok, err := repo.ClaimDocument(ctx, documentID); err != nil || ok {
		t.Fatalf("retry budget ignored: %v %v", ok, err)
	}
	if n, err := repo.RetryDocument(ctx, s, documentID); err != nil || n != 1 {
		t.Fatalf("manual retry: %d %v", n, err)
	}
	third, ok, err := repo.ClaimDocument(ctx, documentID)
	if err != nil || !ok || third.Attempts != 13 {
		t.Fatalf("manual budget/history: attempts=%d ok=%v err=%v", third.Attempts, ok, err)
	}
}
