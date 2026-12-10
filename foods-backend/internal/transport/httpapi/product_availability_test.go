package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func seedPortionAvailability(t *testing.T, pool *pgxpool.Pool, s scope, quota, sold int) string {
	t.Helper()
	ctx := context.Background()
	var productID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO products(organization_id,sku,name,price,quantity_control)
		VALUES($1,$2,$3,'12.00','portions')
		RETURNING id`,
		s.OrganizationID,
		fmt.Sprintf("PORT-%d", time.Now().UnixNano()),
		fmt.Sprintf("Producto porciones %d", time.Now().UnixNano()),
	).Scan(&productID); err != nil {
		t.Fatalf("seed portion product: %v", err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO product_availability(
			organization_id,location_id,product_id,business_date,
			portion_quantity,sold_quantity,manual_status,note,updated_by
		)
		SELECT $1,$2,$3,(now() AT TIME ZONE timezone)::date,$4,$5,'available','',$6
		FROM locations
		WHERE id=$2 AND organization_id=$1`,
		s.OrganizationID, s.LocationID, productID, quota, sold, s.UserID,
	); err != nil {
		t.Fatalf("seed product availability: %v", err)
	}
	return productID
}

func updateAvailabilityRequest(t *testing.T, api *integrationAPI, s scope, productID, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest("PATCH", "/v1/admin/product-availability/"+productID, bytes.NewBufferString(body))
	req.SetPathValue("productId", productID)
	req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, s))
	rec := httptest.NewRecorder()
	api.updateProductAvailability(rec, req)
	return rec
}

func readDailyAvailability(t *testing.T, pool *pgxpool.Pool, s scope, productID string) (int, int, string) {
	t.Helper()
	var quota, sold int
	var status string
	if err := pool.QueryRow(context.Background(), `
		SELECT portion_quantity,sold_quantity,manual_status
		FROM product_availability pa
		JOIN locations l ON l.id=pa.location_id AND l.organization_id=pa.organization_id
		WHERE pa.organization_id=$1 AND pa.location_id=$2 AND pa.product_id=$3
		  AND pa.business_date=(now() AT TIME ZONE l.timezone)::date`,
		s.OrganizationID, s.LocationID, productID,
	).Scan(&quota, &sold, &status); err != nil {
		t.Fatalf("read product availability: %v", err)
	}
	return quota, sold, status
}

func TestUpdateProductAvailabilityRejectsQuotaBelowSold(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	productID := seedPortionAvailability(t, pool, s, 10, 5)

	rec := updateAvailabilityRequest(t, api, s, productID, `{"status":"available","portionQuantity":4,"note":"","reason":"Corrección de conteo"}`)
	if rec.Code != 409 {
		t.Fatalf("expected 409, got %d body=%s", rec.Code, rec.Body.String())
	}
	quota, sold, status := readDailyAvailability(t, pool, s, productID)
	if quota != 10 || sold != 5 || status != "available" {
		t.Fatalf("availability changed after rejected quota: quota=%d sold=%d status=%q", quota, sold, status)
	}
}

func TestUpdateProductAvailabilityStatusOnlyPreservesQuota(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	productID := seedPortionAvailability(t, pool, s, 10, 5)

	rec := updateAvailabilityRequest(t, api, s, productID, `{"status":"sold_out","portionQuantity":null,"note":"","reason":"No queda producción disponible"}`)
	if rec.Code != 204 {
		t.Fatalf("expected sold_out 204, got %d body=%s", rec.Code, rec.Body.String())
	}
	quota, sold, status := readDailyAvailability(t, pool, s, productID)
	if quota != 10 || sold != 5 || status != "sold_out" {
		t.Fatalf("status update modified quota unexpectedly: quota=%d sold=%d status=%q", quota, sold, status)
	}

	rec = updateAvailabilityRequest(t, api, s, productID, `{"status":"available","portionQuantity":null,"note":"","reason":"Producción disponible nuevamente"}`)
	if rec.Code != 204 {
		t.Fatalf("expected reactivate 204, got %d body=%s", rec.Code, rec.Body.String())
	}
	quota, sold, status = readDailyAvailability(t, pool, s, productID)
	if quota != 10 || sold != 5 || status != "available" {
		t.Fatalf("reactivation modified quota unexpectedly: quota=%d sold=%d status=%q", quota, sold, status)
	}
}

func TestUpdateProductAvailabilityAcceptsQuotaAtOrAboveSold(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	productID := seedPortionAvailability(t, pool, s, 10, 5)

	rec := updateAvailabilityRequest(t, api, s, productID, `{"status":"available","portionQuantity":7,"note":"Cupo ajustado","reason":"Corrección de conteo"}`)
	if rec.Code != 204 {
		t.Fatalf("expected 204, got %d body=%s", rec.Code, rec.Body.String())
	}
	quota, sold, status := readDailyAvailability(t, pool, s, productID)
	if quota != 7 || sold != 5 || status != "available" {
		t.Fatalf("unexpected updated availability: quota=%d sold=%d status=%q", quota, sold, status)
	}
}

func TestListProductAvailabilityCountsDailySalesAcrossControls(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()

	portionsID := seedPortionAvailability(t, pool, s, 10, 4)

	var invProductID, invItemID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO products(organization_id,sku,name,price,quantity_control)
		VALUES($1,$2,'Gaseosa prueba','6.00','inventory')
		RETURNING id`,
		s.OrganizationID, fmt.Sprintf("INV-%d", time.Now().UnixNano()),
	).Scan(&invProductID); err != nil {
		t.Fatalf("seed inventory product: %v", err)
	}
	if err := pool.QueryRow(ctx, `
		INSERT INTO inventory_items(organization_id,product_id,sku,name,unit,minimum_stock)
		VALUES($1,$2,$3,'Gaseosa prueba','und',2)
		RETURNING id`,
		s.OrganizationID, invProductID, fmt.Sprintf("ITEM-%d", time.Now().UnixNano()),
	).Scan(&invItemID); err != nil {
		t.Fatalf("seed inventory item: %v", err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO stock_balances(organization_id,location_id,inventory_item_id,quantity)
		VALUES($1,$2,$3,20)`,
		s.OrganizationID, s.LocationID, invItemID,
	); err != nil {
		t.Fatalf("seed stock balance: %v", err)
	}

	insertOrder := func(status string, createdSQL string, qty int) {
		t.Helper()
		var orderID string
		if err := pool.QueryRow(ctx, `
			INSERT INTO orders(organization_id,location_id,channel,status,created_at)
			VALUES($1,$2,'mostrador',$3,`+createdSQL+`)
			RETURNING id`,
			s.OrganizationID, s.LocationID, status,
		).Scan(&orderID); err != nil {
			t.Fatalf("seed order (%s): %v", status, err)
		}
		if _, err := pool.Exec(ctx, `
			INSERT INTO order_items(organization_id,order_id,product_id,name,qty,unit_price)
			VALUES($1,$2,$3,'Gaseosa prueba',$4,'6.00')`,
			s.OrganizationID, orderID, invProductID, qty,
		); err != nil {
			t.Fatalf("seed order item: %v", err)
		}
	}

	insertOrder("entregado", "now()", 3)
	insertOrder("preparando", "now()", 2)
	insertOrder("cancelado", "now()", 4)
	insertOrder("entregado", "now() - interval '2 days'", 6)

	req := httptest.NewRequest("GET", "/v1/admin/product-availability?page=1&pageSize=20", nil)
	req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, s))
	rec := httptest.NewRecorder()
	api.listProductAvailability(rec, req)
	if rec.Code != 200 {
		t.Fatalf("expected 200, got %d body=%s", rec.Code, rec.Body.String())
	}
	var payload struct {
		Items []struct {
			ProductID    string   `json:"productId"`
			SoldQuantity int      `json:"soldQuantity"`
			Remaining    *float64 `json:"remaining"`
		} `json:"items"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	soldByID := map[string]int{}
	for _, it := range payload.Items {
		soldByID[it.ProductID] = it.SoldQuantity
	}
	if soldByID[invProductID] != 5 {
		t.Fatalf("inventory soldQuantity = %d, want 5 (ignores cancelled and past days)", soldByID[invProductID])
	}
	if soldByID[portionsID] != 4 {
		t.Fatalf("portions soldQuantity = %d, want 4", soldByID[portionsID])
	}
}
