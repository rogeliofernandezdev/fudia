package main

import (
	"context"
	"testing"
)

func TestPushOnlySourcesPublishOnceAfterCommit(t *testing.T) {
	db, scope := liveFixture(t)
	ctx := context.Background()
	if _, err := db.Exec(ctx, `DELETE FROM async_signals WHERE payload->>'organization'=$1`, scope.OrganizationID); err != nil {
		t.Fatal(err)
	}
	tx, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `INSERT INTO pay_pairing_codes(organization_id,location_id,code,created_by,expires_at) VALUES($1::uuid,$2,'test-'||($1::uuid)::text,$3,now()+interval '10 minutes')`, scope.OrganizationID, scope.LocationID, scope.UserID); err != nil {
		t.Fatal(err)
	}
	var image string
	if err := tx.QueryRow(ctx, `INSERT INTO product_images(organization_id,location_id,uploaded_by,content_type,size_bytes,width,height,expires_at) VALUES($1,$2,$3,'image/png',1,1,1,now()+interval '1 hour') RETURNING id::text`, scope.OrganizationID, scope.LocationID, scope.UserID).Scan(&image); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `UPDATE product_images SET status='READY' WHERE id=$1`, image); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `UPDATE organizations SET founded_on=CURRENT_DATE WHERE id=$1`, scope.OrganizationID); err != nil {
		t.Fatal(err)
	}
	var before int
	if err := db.QueryRow(ctx, `SELECT count(*) FROM async_signals WHERE channel='firestore' AND payload->>'organization'=$1`, scope.OrganizationID).Scan(&before); err != nil || before != 0 {
		t.Fatalf("signals before commit=%d: %v", before, err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	rows, err := db.Query(ctx, `SELECT payload->>'topic',COALESCE(payload->>'location',''),count(*) FROM async_signals WHERE channel='firestore' AND payload->>'organization'=$1 GROUP BY 1,2`, scope.OrganizationID)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	topics := map[string]int{}
	for rows.Next() {
		var topic, location string
		var count int
		if err := rows.Scan(&topic, &location, &count); err != nil {
			t.Fatal(err)
		}
		if location != "" {
			t.Errorf("company-wide source was restricted to %s", location)
		}
		topics[topic] = count
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	for _, topic := range []string{"pay", "catalog", "access"} {
		if topics[topic] != 1 {
			t.Errorf("%s: expected one durable signal, got %d", topic, topics[topic])
		}
	}
}
