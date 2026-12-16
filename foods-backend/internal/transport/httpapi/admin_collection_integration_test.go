package httpapi

import (
	"context"
	"encoding/json"
	"testing"
)

func TestAdministratorCollectsOnlyInAssignedShift(t *testing.T) {
	api, s, role := seedIdentityAdministrator(t)
	ctx := context.Background()
	if _, err := api.db.Exec(ctx, `UPDATE roles SET system_key='administrator',permissions=ARRAY['cash.read','cash.manage','cash.registers.manage','orders.read'],menu_access=ARRAY['pos','caja'] WHERE id=$1`, role); err != nil {
		t.Fatal(err)
	}
	call := companySession(t, api, s)
	check := func(method, path string, body any, status int) []byte {
		t.Helper()
		w := call(method, path, body)
		if w.Code != status {
			t.Fatalf("%s %s: want %d got %d %s", method, path, status, w.Code, w.Body.String())
		}
		return w.Body.Bytes()
	}
	order := func() string {
		t.Helper()
		var id string
		if err := api.db.QueryRow(ctx, `INSERT INTO orders(organization_id,location_id,channel,status,total,created_by) VALUES($1,$2,'recojo','listo',10,$3) RETURNING id`, s.OrganizationID, s.LocationID, s.UserID).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	access := func(expected string) {
		t.Helper()
		var out struct {
			Shift          *struct{ ID string } `json:"shift"`
			AssignedShift  *struct{ ID string } `json:"assignedShift"`
			Shifts         []json.RawMessage    `json:"shifts"`
			CanChooseShift bool                 `json:"canChooseShift"`
		}
		body := check("GET", "/v1/admin/pos/access", nil, 200)
		if err := json.Unmarshal(body, &out); err != nil {
			t.Fatal(err)
		}
		if out.CanChooseShift || len(out.Shifts) != 0 {
			t.Fatalf("manual selection exposed: %s", body)
		}
		if expected == "" {
			if out.Shift != nil || out.AssignedShift != nil {
				t.Fatalf("another cashier's turn was assigned: %s", body)
			}
		} else if out.Shift == nil || out.AssignedShift == nil || out.Shift.ID != expected || out.AssignedShift.ID != expected {
			t.Fatalf("own assignment not selected: %s", body)
		}
	}
	access("")
	check("POST", "/v1/admin/payments", map[string]any{"orderId": order(), "method": "cash", "amount": 10}, 409)
	// Other open registers never substitute the authenticated actor's assignment.
	others := []string{}
	for _, name := range []string{"Caja de Madison", "Caja de Ruth"} {
		var other string
		if err := api.db.QueryRow(ctx, `WITH owner AS (
   INSERT INTO users(organization_id,email,full_name,password_hash) VALUES($1,gen_random_uuid()||'@example.test',$3,'test') RETURNING id
  ), register AS (
   INSERT INTO cash_registers(organization_id,location_id,name,created_by) VALUES($1,$2,$3,$4) RETURNING id
  ) INSERT INTO cash_shifts(organization_id,location_id,cash_register_id,opened_by,business_date)
  SELECT $1,$2,register.id,owner.id,current_date FROM register,owner RETURNING id`, s.OrganizationID, s.LocationID, name, s.UserID).Scan(&other); err != nil {
			t.Fatal(err)
		}
		others = append(others, other)
		access("")
		check("POST", "/v1/admin/payments", map[string]any{"orderId": order(), "method": "cash", "amount": 10}, 409)
		check("POST", "/v1/admin/payments", map[string]any{"orderId": order(), "method": "cash", "amount": 10, "shiftId": other}, 409)
	}
	var register struct{ ID string }
	if err := json.Unmarshal(check("POST", "/v1/admin/cash-registers", map[string]any{"name": "Caja del administrador"}, 201), &register); err != nil {
		t.Fatal(err)
	}
	var own struct{ ID string }
	if err := json.Unmarshal(check("POST", "/v1/admin/cash-shifts", map[string]any{"cashRegisterId": register.ID, "openingAmount": 100}, 201), &own); err != nil {
		t.Fatal(err)
	}
	access(own.ID)
	firstOrder, batchOrder := order(), order()
	check("POST", "/v1/admin/payments", map[string]any{"orderId": firstOrder, "method": "cash", "amount": 10}, 201)
	check("POST", "/v1/operations/payments/batch", map[string]any{"orderId": batchOrder, "payments": []map[string]any{{"method": "cash", "amount": 4}, {"method": "card", "amount": 6}}}, 201)
	// A previous client may echo the current turn, but cannot send another one.
	check("POST", "/v1/admin/payments", map[string]any{"orderId": order(), "method": "cash", "amount": 10, "shiftId": own.ID}, 201)
	foreign := seedInventoryScope(t, api.db)
	for _, spoofed := range append(others, foreign.LocationID) {
		check("POST", "/v1/admin/payments", map[string]any{"orderId": order(), "method": "cash", "amount": 10, "shiftId": spoofed}, 403)
	}
	var count, wrong int
	if err := api.db.QueryRow(ctx, `SELECT count(*)::int,count(*) FILTER(WHERE shift_id<>$2 OR created_by<>$3)::int FROM payments WHERE organization_id=$1`, s.OrganizationID, own.ID, s.UserID).Scan(&count, &wrong); err != nil || count != 4 || wrong != 0 {
		t.Fatalf("payment attribution: count=%d wrong=%d error=%v", count, wrong, err)
	}
	if err := api.db.QueryRow(ctx, `SELECT count(*) FILTER(WHERE shift_id<>$2 OR created_by<>$3)::int FROM cash_movements WHERE organization_id=$1`, s.OrganizationID, own.ID, s.UserID).Scan(&wrong); err != nil || wrong != 0 {
		t.Fatalf("movement attribution wrong=%d error=%v", wrong, err)
	}
	check("POST", "/v1/admin/cash-shifts/"+own.ID+"/close", map[string]any{"countedAmount": 124}, 200)
	access("")
	check("POST", "/v1/admin/payments", map[string]any{"orderId": order(), "method": "cash", "amount": 10}, 409)
}
