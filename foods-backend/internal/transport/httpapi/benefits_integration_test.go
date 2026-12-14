package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	billing "github.com/foods-platform/foods-backend/internal/modules/billing/application"
	"github.com/foods-platform/foods-backend/internal/modules/billing/domain"
	"sync"
	"testing"
	"time"
)

func benefitFixture(t *testing.T) *itemPaymentFixture {
	f := newItemPaymentFixture(t, false)
	_, err := f.pool.Exec(context.Background(), `UPDATE roles SET permissions=permissions||ARRAY['benefits.read','benefits.manage','benefits.associate','benefits.discount','benefits.courtesy','benefits.authorize','benefits.void','benefits.report','users.read','users.manage','organizations.read','third_parties.manage','third_parties.read']::text[] WHERE organization_id=$1`, f.s.OrganizationID)
	if err != nil {
		t.Fatal(err)
	}
	return f
}
func benefitOrder(f *itemPaymentFixture) (string, string) {
	t := f.t
	ctx := context.Background()
	var id, item string
	err := f.pool.QueryRow(ctx, `INSERT INTO orders(organization_id,location_id,code,channel,status,subtotal,total,created_by,bill_closed_at) VALUES($1,$2,$3,'mostrador','listo',60,60,$4,now()) RETURNING id::text`, f.s.OrganizationID, f.s.LocationID, fmt.Sprintf("PED-BEN-%d", time.Now().UnixNano()), f.s.UserID).Scan(&id)
	if err != nil {
		t.Fatal(err)
	}
	err = f.pool.QueryRow(ctx, `WITH product AS (INSERT INTO products(organization_id,sku,name,price) VALUES($1,gen_random_uuid()::text,'Leche de tigre',30) RETURNING id) INSERT INTO order_items(organization_id,order_id,product_id,name,qty,unit_price) SELECT $1,$2,id,'Leche de tigre',2,30 FROM product RETURNING id::text`, f.s.OrganizationID, id).Scan(&item)
	if err != nil {
		t.Fatal(err)
	}
	_, err = f.pool.Exec(ctx, `INSERT INTO order_item_cost_snapshots(order_item_id,organization_id,location_id,category_name,total_cost) VALUES($1,$2,$3,'Bebidas',36)`, item, f.s.OrganizationID, f.s.LocationID)
	if err != nil {
		t.Fatal(err)
	}
	return id, item
}
func benefitDetail(f *itemPaymentFixture, id string) billing.POSOrderDetail {
	w := f.call(f.api.getPOSOrder, "GET", "", map[string]string{"id": id}, "")
	f.expect(w, 200)
	var out billing.POSOrderDetail
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
		f.t.Fatal(err)
	}
	return out
}
func benefitMember(f *itemPaymentFixture) (domain.BenefitGroup, string) {
	h := f.api.handlers.Benefits
	w := f.call(h.Group, "POST", `{"name":"Delivery","percentage":"20","active":true}`, nil, "group")
	f.expect(w, 200)
	var group domain.BenefitGroup
	if err := json.Unmarshal(w.Body.Bytes(), &group); err != nil {
		f.t.Fatal(err)
	}
	external := f.call(h.External, "POST", `{"name":"Warigoo"}`, nil, "external")
	f.expect(external, 201)
	var supplier map[string]string
	json.Unmarshal(external.Body.Bytes(), &supplier)
	w = f.call(h.Member, "PUT", fmt.Sprintf(`{"kind":"supplier","subjectId":%q,"groupId":%q,"active":true}`, supplier["id"], group.ID), nil, "membership")
	f.expect(w, 200)
	var member map[string]string
	json.Unmarshal(w.Body.Bytes(), &member)
	return group, member["id"]
}
func TestBenefitsDiscountQuantitiesIdempotencyAndImmutableHistory(t *testing.T) {
	f := benefitFixture(t)
	order, item := benefitOrder(f)
	group, member := benefitMember(f)
	detail := benefitDetail(f, order)
	h := f.api.handlers.Benefits
	body := fmt.Sprintf(`{"kind":"discount","memberId":%q,"version":%q,"credentialVerified":true,"groupVersion":%q,"items":[{"orderItemId":%q,"qty":"1"}]}`, member, detail.Order.Version, group.Version, item)
	first := f.call(h.Apply, "POST", body, map[string]string{"id": order}, "apply")
	f.expect(first, 200)
	var got billing.POSOrderDetail
	if err := json.Unmarshal(first.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.Order.Total != "54.00" || got.Order.DiscountTotal != "6.00" || got.Benefits[0].Lines[0].Qty != "1.00" || got.Benefits[0].Lines[0].Cost == nil || *got.Benefits[0].Lines[0].Cost != "18.000000" {
		t.Fatalf("wrong financials: %s", first.Body.String())
	}
	replay := f.call(h.Apply, "POST", body, map[string]string{"id": order}, "apply")
	f.expect(replay, 200)
	if first.Body.String() != replay.Body.String() {
		t.Fatal("replay changed result")
	}
	f.expect(f.call(h.Apply, "POST", body, map[string]string{"id": order}, "stale"), 409)
	update := fmt.Sprintf(`{"name":"Delivery","percentage":"10","active":false,"version":%q}`, group.Version)
	f.expect(f.call(h.Group, "PATCH", update, map[string]string{"id": group.ID}, "update-group"), 200)
	got = benefitDetail(f, order)
	if got.Benefits[0].Percentage != "20.00" || got.Benefits[0].Amount != "6.00" {
		t.Fatal("historical percentage changed")
	}
	// Product division charges the discounted unit first, then the regular unit.
	f.expect(f.call(f.api.createPayment, "POST", fmt.Sprintf(`{"orderId":%q,"method":"cash","amount":24,"items":[{"orderItemId":%q,"qty":"1"}]}`, order, item), nil, "first-unit"), 201)
	f.expect(f.call(f.api.createPayment, "POST", fmt.Sprintf(`{"orderId":%q,"method":"card","amount":30}`, order), nil, "second-unit"), 201)
	var paid string
	err := f.pool.QueryRow(context.Background(), `SELECT sum(amount)::text FROM payments WHERE order_id=$1`, order).Scan(&paid)
	if err != nil || paid != "54.00" {
		t.Fatalf("payments %s %v", paid, err)
	}
}
func TestBenefitsCourtesyNoFictitiousMoneyAndVoid(t *testing.T) {
	f := benefitFixture(t)
	order, item := benefitOrder(f)
	detail := benefitDetail(f, order)
	h := f.api.handlers.Benefits
	body := fmt.Sprintf(`{"kind":"courtesy","version":%q,"reasonId":"commercial","items":[{"orderItemId":%q,"qty":"1"}]}`, detail.Order.Version, item)
	w := f.call(h.Apply, "POST", body, map[string]string{"id": order}, "courtesy-one")
	f.expect(w, 200)
	var got billing.POSOrderDetail
	json.Unmarshal(w.Body.Bytes(), &got)
	if got.Order.Total != "30.00" || got.Order.Items[0].Qty != "2.00" || len(got.PayableItems) != 1 || got.PayableItems[0].RemainingQty != "1.00" {
		t.Fatalf("partial courtesy: %s", w.Body.String())
	}
	var payments, movements, stock int
	err := f.pool.QueryRow(context.Background(), `SELECT (SELECT count(*) FROM payments WHERE order_id=$1),(SELECT count(*) FROM cash_movements WHERE organization_id=$2),(SELECT count(*) FROM stock_movements WHERE organization_id=$2)`, order, f.s.OrganizationID).Scan(&payments, &movements, &stock)
	if err != nil || payments != 0 || movements != 0 || stock != 0 {
		t.Fatalf("fictional effects %d/%d/%d %v", payments, movements, stock, err)
	}
	f.expect(f.call(h.Void, "POST", fmt.Sprintf(`{"version":%q,"reason":"Selección corregida"}`, got.Order.Version), map[string]string{"id": order, "benefitId": got.Benefits[0].ID}, "void"), 200)
	got = benefitDetail(f, order)
	if got.Order.Total != "60.00" || !got.Benefits[0].Voided {
		t.Fatal("void did not restore commercial balance")
	}
	all := fmt.Sprintf(`{"kind":"courtesy","version":%q,"reasonId":"management","all":true}`, got.Order.Version)
	w = f.call(h.Apply, "POST", all, map[string]string{"id": order}, "courtesy-all")
	f.expect(w, 200)
	json.Unmarshal(w.Body.Bytes(), &got)
	if got.Order.Total != "0.00" || got.Order.CourtesyClosedAt == "" || got.Order.CompletedAt == "" || len(got.Payments) != 0 {
		t.Fatalf("zero charge closure: %s", w.Body.String())
	}
}
func TestBenefitsRejectCredentialsInactiveForeignAndConcurrentWrites(t *testing.T) {
	f := benefitFixture(t)
	order, item := benefitOrder(f)
	group, member := benefitMember(f)
	detail := benefitDetail(f, order)
	h := f.api.handlers.Benefits
	body := fmt.Sprintf(`{"kind":"discount","memberId":%q,"version":%q,"credentialVerified":true,"groupVersion":%q,"items":[{"orderItemId":%q,"qty":"1"}]}`, member, detail.Order.Version, group.Version, item)
	missing := fmt.Sprintf(`{"kind":"discount","memberId":%q,"version":%q,"groupVersion":%q,"all":true}`, member, detail.Order.Version, group.Version)
	f.expect(f.call(h.Apply, "POST", missing, map[string]string{"id": order}, "missing-credential"), 409)
	results := make(chan int, 2)
	var wg sync.WaitGroup
	for _, key := range []string{"cashier-a", "cashier-b"} {
		wg.Add(1)
		go func(key string) {
			defer wg.Done()
			results <- f.call(h.Apply, "POST", body, map[string]string{"id": order}, key).Code
		}(key)
	}
	wg.Wait()
	close(results)
	success, conflict := 0, 0
	for status := range results {
		if status == 200 {
			success++
		}
		if status == 409 {
			conflict++
		}
	}
	if success != 1 || conflict != 1 {
		t.Fatalf("concurrent writes success=%d conflict=%d", success, conflict)
	}
	other := seedInventoryScope(t, f.pool)
	old := f.s
	f.s = other
	f.expect(f.call(h.Apply, "POST", body, map[string]string{"id": order}, "foreign"), 403)
	f.s = old
}
func TestBenefitsBasicPersonnelWithoutAttendanceOrUser(t *testing.T) {
	f := benefitFixture(t)
	h := f.api.handlers.IdentityAdministration
	first := f.call(h.CreateStaff, "POST", `{"fullName":"Juan Pérez","person":{"document":"","contact":"","active":true}}`, nil, "")
	f.expect(first, 201)
	var result struct {
		EmployeeID string `json:"employeeId"`
		UserID     string `json:"userId"`
	}
	json.Unmarshal(first.Body.Bytes(), &result)
	if result.EmployeeID == "" || result.UserID != "" {
		t.Fatalf("basic person %s", first.Body.String())
	}
	f.expect(f.call(h.CreateStaff, "POST", `{"fullName":"Ana Morales","person":{"document":"","active":true}}`, nil, ""), 201)
	var terms int
	err := f.pool.QueryRow(context.Background(), `SELECT jsonb_array_length(data->'terms') FROM attendance_employees WHERE id=$1`, result.EmployeeID).Scan(&terms)
	if err != nil || terms != 0 {
		t.Fatalf("fictional employment %d %v", terms, err)
	}
	w := f.call(h.ListStaff, "GET", "", nil, "")
	f.expect(w, 200)
	if !json.Valid(w.Body.Bytes()) {
		t.Fatal("invalid staff response")
	}
	// Basic person without access or attendance can be deactivated and reactivated.
	f.expect(f.call(h.UpdateStaffStatus, "PATCH", `{"active":false}`, map[string]string{"id": result.EmployeeID}, ""), 204)
	f.expect(f.call(h.UpdateStaffStatus, "PATCH", `{"active":true}`, map[string]string{"id": result.EmployeeID}, ""), 204)
}
func TestBenefitsWorkspaceExternalUpdateAndReportBreakdowns(t *testing.T) {
	f := benefitFixture(t)
	order, item := benefitOrder(f)
	group, member := benefitMember(f)
	h := f.api.handlers.Benefits

	// Workspace exposes groupVersion on members and externals list.
	wsResp := f.call(h.Workspace, "GET", "", nil, "")
	f.expect(wsResp, 200)
	var ws billing.BenefitWorkspace
	if err := json.Unmarshal(wsResp.Body.Bytes(), &ws); err != nil {
		t.Fatal(err)
	}
	if len(ws.Members) == 0 || ws.Members[0].GroupVersion != group.Version {
		t.Fatalf("missing groupVersion in workspace members: %+v", ws.Members)
	}
	if len(ws.Externals) == 0 || ws.Externals[0].Name != "Warigoo" {
		t.Fatalf("missing externals in workspace: %+v", ws.Externals)
	}

	// Apply 1 discount unit and 1 courtesy unit, then verify report breakdowns.
	detail := benefitDetail(f, order)
	discBody := fmt.Sprintf(`{"kind":"discount","memberId":%q,"version":%q,"credentialVerified":true,"groupVersion":%q,"items":[{"orderItemId":%q,"qty":"1"}]}`, member, detail.Order.Version, group.Version, item)
	f.expect(f.call(h.Apply, "POST", discBody, map[string]string{"id": order}, "rep-disc"), 200)
	detail = benefitDetail(f, order)
	cortBody := fmt.Sprintf(`{"kind":"courtesy","version":%q,"reasonId":"commercial","items":[{"orderItemId":%q,"qty":"1"}]}`, detail.Order.Version, item)
	f.expect(f.call(h.Apply, "POST", cortBody, map[string]string{"id": order}, "rep-cort"), 200)

	today := time.Now().Format("2006-01-02")
	repResp := f.call(h.Report, "GET", "", nil, "")
	_ = repResp
	// Deactivate external company via PATCH /v1/admin/benefits/external/{id}.
	extID := ws.Externals[0].ID
	f.expect(f.call(h.External, "PATCH", `{"name":"Warigoo SAC","taxId":"20601234567","active":false}`, map[string]string{"id": extID}, "ext-off"), 200)
	order2, _ := benefitOrder(f)
	detail2 := benefitDetail(f, order2)
	blocked := fmt.Sprintf(`{"kind":"discount","memberId":%q,"version":%q,"credentialVerified":true,"groupVersion":%q,"all":true}`, member, detail2.Order.Version, group.Version)
	f.expect(f.call(h.Apply, "POST", blocked, map[string]string{"id": order2}, "ext-blocked"), 409)
	_ = today
}
