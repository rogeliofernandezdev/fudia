package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"testing"

	"github.com/jackc/pgx/v5"
)

func TestPaymentMethodsAreDatabaseDriven(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	ctx := context.Background()

	if _, err := pool.Exec(ctx, `
		INSERT INTO payment_methods(
			organization_id,code,name,description,active,sales_enabled,expenses_enabled,affects_cash,sort_order
		) VALUES($1,'voucher','Vale interno','Medio creado desde datos',true,true,true,false,55)
	`, s.OrganizationID); err != nil {
		t.Fatal(err)
	}
	method, err := getPaymentMethod(ctx, pool, s.OrganizationID, "voucher", "sales")
	if err != nil {
		t.Fatalf("database-defined payment method should be accepted: %v", err)
	}
	if method.Code != "voucher" || method.Name != "Vale interno" || method.AffectsCash {
		t.Fatalf("unexpected method: %#v", method)
	}
	if _, err := pool.Exec(ctx, `UPDATE payment_methods SET active=false WHERE organization_id=$1 AND code='voucher'`, s.OrganizationID); err != nil {
		t.Fatal(err)
	}
	if _, err := getPaymentMethod(ctx, pool, s.OrganizationID, "voucher", "sales"); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("inactive database method must be rejected, got %v", err)
	}
}

func TestPaymentMethodAdminLifecycle(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)

	// This disposable catalog starts with three entries; deactivation does not free a slot.
	if _, err := pool.Exec(context.Background(), `DELETE FROM payment_methods WHERE organization_id=$1 AND code='plin'`, s.OrganizationID); err != nil {
		t.Fatal(err)
	}
	createReq := httptest.NewRequest("POST", "/v1/admin/payment-methods", bytes.NewBufferString(`{
		"code":"voucher",
		"name":"Vale interno",
		"description":"Convenio corporativo",
		"salesEnabled":true,
		"expensesEnabled":false,
		"affectsCash":false,
		"sortOrder":60
	}`))
	createReq = createReq.WithContext(context.WithValue(createReq.Context(), scopeKey{}, s))
	createRec := httptest.NewRecorder()
	api.createPaymentMethod(createRec, createReq)
	if createRec.Code != 201 {
		t.Fatalf("create payment method: %d %s", createRec.Code, createRec.Body.String())
	}
	var created paymentMethodView
	if err := json.Unmarshal(createRec.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	if created.Code != "voucher" || created.Name != "Vale interno" || !created.SalesEnabled || created.ExpensesEnabled {
		t.Fatalf("unexpected created method: %#v", created)
	}

	updateReq := httptest.NewRequest("PATCH", "/v1/admin/payment-methods/voucher", bytes.NewBufferString(`{
		"name":"Vale empresa",
		"description":"Convenio actualizado",
		"salesEnabled":true,
		"expensesEnabled":true,
		"affectsCash":false,
		"sortOrder":65
	}`))
	updateReq.SetPathValue("code", "voucher")
	updateReq = updateReq.WithContext(context.WithValue(updateReq.Context(), scopeKey{}, s))
	updateRec := httptest.NewRecorder()
	api.updatePaymentMethod(updateRec, updateReq)
	if updateRec.Code != 200 {
		t.Fatalf("update payment method: %d %s", updateRec.Code, updateRec.Body.String())
	}

	statusReq := httptest.NewRequest("PATCH", "/v1/admin/payment-methods/voucher/status", bytes.NewBufferString(`{"active":false}`))
	statusReq.SetPathValue("code", "voucher")
	statusReq = statusReq.WithContext(context.WithValue(statusReq.Context(), scopeKey{}, s))
	statusRec := httptest.NewRecorder()
	api.updatePaymentMethodStatus(statusRec, statusReq)
	if statusRec.Code != 204 {
		t.Fatalf("deactivate payment method: %d %s", statusRec.Code, statusRec.Body.String())
	}
	if _, err := getPaymentMethod(context.Background(), pool, s.OrganizationID, "voucher", "sales"); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("deactivated method must not be operational, got %v", err)
	}
}

func TestPaymentMethodAutoCodeOrderAndReorder(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()

	if _, err := pool.Exec(ctx, `DELETE FROM payment_methods WHERE organization_id=$1 AND code='plin'`, s.OrganizationID); err != nil {
		t.Fatal(err)
	}
	createReq := httptest.NewRequest("POST", "/v1/admin/payment-methods", bytes.NewBufferString(`{
		"name":"Vale corporativo",
		"description":"Consumo de oficina",
		"salesEnabled":true,
		"expensesEnabled":false,
		"affectsCash":false
	}`))
	createReq = createReq.WithContext(context.WithValue(createReq.Context(), scopeKey{}, s))
	createRec := httptest.NewRecorder()
	api.createPaymentMethod(createRec, createReq)
	if createRec.Code != 201 {
		t.Fatalf("auto create payment method: %d %s", createRec.Code, createRec.Body.String())
	}
	var created paymentMethodView
	if err := json.Unmarshal(createRec.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	if created.Code != "vale_corporativo" || created.SortOrder != 40 {
		t.Fatalf("expected auto slug vale_corporativo and sortOrder 40, got %#v", created)
	}

	updateReq := httptest.NewRequest("PATCH", "/v1/admin/payment-methods/vale_corporativo", bytes.NewBufferString(`{
		"name":"Vale empresa",
		"description":"Actualizado",
		"salesEnabled":true,
		"expensesEnabled":true,
		"affectsCash":false
	}`))
	updateReq.SetPathValue("code", "vale_corporativo")
	updateReq = updateReq.WithContext(context.WithValue(updateReq.Context(), scopeKey{}, s))
	updateRec := httptest.NewRecorder()
	api.updatePaymentMethod(updateRec, updateReq)
	if updateRec.Code != 200 {
		t.Fatalf("update without sortOrder: %d %s", updateRec.Code, updateRec.Body.String())
	}
	var updated paymentMethodView
	if err := json.Unmarshal(updateRec.Body.Bytes(), &updated); err != nil {
		t.Fatal(err)
	}
	if updated.SortOrder != 40 {
		t.Fatalf("update without sortOrder must preserve order 40, got %d", updated.SortOrder)
	}

	reorderReq := httptest.NewRequest("PATCH", "/v1/admin/payment-methods/order", bytes.NewBufferString(`{"codes":["vale_corporativo","cash","card","yape"]}`))
	reorderReq = reorderReq.WithContext(context.WithValue(reorderReq.Context(), scopeKey{}, s))
	reorderRec := httptest.NewRecorder()
	api.reorderPaymentMethods(reorderRec, reorderReq)
	if reorderRec.Code != 204 {
		t.Fatalf("reorder payment methods: %d %s", reorderRec.Code, reorderRec.Body.String())
	}
	var newOrder int
	if err := pool.QueryRow(ctx, `SELECT sort_order FROM payment_methods WHERE organization_id=$1 AND code='vale_corporativo'`, s.OrganizationID).Scan(&newOrder); err != nil || newOrder != 10 {
		t.Fatalf("expected vale_corporativo first with sort_order 10, got %d (%v)", newOrder, err)
	}
}

func TestPaymentMethodAdminProtectsLastOperationalMethod(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()

	if _, err := pool.Exec(ctx, `
		UPDATE payment_methods
		SET active=(code='cash'),sales_enabled=(code='cash'),expenses_enabled=(code='cash')
		WHERE organization_id=$1
	`, s.OrganizationID); err != nil {
		t.Fatal(err)
	}

	req := httptest.NewRequest("PATCH", "/v1/admin/payment-methods/cash/status", bytes.NewBufferString(`{"active":false}`))
	req.SetPathValue("code", "cash")
	req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, s))
	rec := httptest.NewRecorder()
	api.updatePaymentMethodStatus(rec, req)
	if rec.Code != 409 {
		t.Fatalf("expected continuity conflict, got %d %s", rec.Code, rec.Body.String())
	}
	var active bool
	if err := pool.QueryRow(ctx, `SELECT active FROM payment_methods WHERE organization_id=$1 AND code='cash'`, s.OrganizationID).Scan(&active); err != nil {
		t.Fatal(err)
	}
	if !active {
		t.Fatal("rollback must keep the last operational method active")
	}
}
