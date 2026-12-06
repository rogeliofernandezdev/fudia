package httpapi

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"testing"
)

// Reproduce el caso real: buscar «sa» encuentra nombres «Mesa», mientras que
// el canal Salón debe cotejarse con sus propios pedidos del dashboard.
func TestSalesChannelFilterMatchesDashboardWithoutInferringSearchText(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	ctx := context.Background()
	id := func(sql string, args ...any) string {
		t.Helper()
		var value string
		if err := pool.QueryRow(ctx, sql, args...).Scan(&value); err != nil {
			t.Fatal(err)
		}
		return value
	}
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	register := id(`INSERT INTO cash_registers(organization_id,location_id,name,created_by) VALUES($1,$2,'Caja de prueba',$3) RETURNING id`, s.OrganizationID, s.LocationID, s.UserID)
	shift := id(`INSERT INTO cash_shifts(organization_id,location_id,cash_register_id,opened_by,business_date) VALUES($1,$2,$3,$4,CURRENT_DATE) RETURNING id`, s.OrganizationID, s.LocationID, register, s.UserID)
	mesa := id(`INSERT INTO tables(organization_id,location_id,name,qr_token) VALUES($1,$2,'Mesa 2',gen_random_uuid()::text) RETURNING id`, s.OrganizationID, s.LocationID)
	number := id(`INSERT INTO tables(organization_id,location_id,name,qr_token) VALUES($1,$2,'3',gen_random_uuid()::text) RETURNING id`, s.OrganizationID, s.LocationID)
	paidOrder := func(channel string, table any, amount int) {
		t.Helper()
		order := id(`INSERT INTO orders(organization_id,location_id,channel,table_id,status,total,completed_at,created_by) VALUES($1,$2,$3,$4,'entregado',$5,now(),$6) RETURNING id`, s.OrganizationID, s.LocationID, channel, table, amount, s.UserID)
		exec(`INSERT INTO payments(organization_id,location_id,order_id,shift_id,method,amount,created_by) VALUES($1,$2,$3,$4,'cash',$5,$6)`, s.OrganizationID, s.LocationID, order, shift, amount, s.UserID)
	}
	for i := 0; i < 10; i++ {
		paidOrder("salon", mesa, 12)
	}
	paidOrder("salon", mesa, 13)
	for _, amount := range []int{5, 5, 5, 30, 10, 20} {
		paidOrder("salon", number, amount)
	}
	for i := 0; i < 6; i++ {
		paidOrder("whatsapp", mesa, 10)
	}
	paidOrder("recojo", nil, 20)
	paidOrder("mostrador", nil, 20)
	otherLocation := id(`INSERT INTO locations(organization_id,name,code) VALUES($1,'Otro local','SALES-OTHER') RETURNING id`, s.OrganizationID)
	exec(`INSERT INTO orders(organization_id,location_id,channel,status,total,paid_amount,created_by) VALUES($1,$2,'salon','entregado',999,999,$3)`, s.OrganizationID, otherLocation, s.UserID)
	api := New(pool)
	check := func(query string, expectedCount int, expectedAmount string, expectedItems int) {
		t.Helper()
		req := httptest.NewRequest("GET", "/v1/admin/pos/orders?paymentStatus=paid&"+query, nil)
		req = req.WithContext(context.WithValue(ctx, scopeKey{}, s))
		rec := httptest.NewRecorder()
		api.listPOSOrders(rec, req)
		var out struct {
			Total          int                 `json:"total"`
			AmountTotal    string              `json:"amountTotal"`
			Items          []json.RawMessage   `json:"items"`
			ChannelOptions []map[string]string `json:"channelOptions"`
		}
		if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &out) != nil {
			t.Fatalf("sales %s: %d %s", query, rec.Code, rec.Body.String())
		}
		if out.Total != expectedCount || out.AmountTotal != expectedAmount || len(out.Items) != expectedItems {
			t.Fatalf("sales %s: total=%d amount=%s rows=%d", query, out.Total, out.AmountTotal, len(out.Items))
		}
		if len(out.ChannelOptions) != 4 || out.ChannelOptions[0]["value"] != "salon" {
			t.Fatalf("the same response must supply the channel catalog: %+v", out.ChannelOptions)
		}
	}
	check("q=sa&pageSize=100", 17, "193.00", 17)
	check("channel=salon&pageSize=100", 17, "208.00", 17)
	check("channel=salon&pageSize=1", 17, "208.00", 1)
	check("channel=salon&q=sa&pageSize=100", 11, "133.00", 11)
	check("channel=whatsapp&pageSize=100", 6, "60.00", 6)
	check("channel=recojo&pageSize=100", 2, "40.00", 2)
	check("channel=delivery", 0, "0", 0)
	check("pageSize=100", 25, "308.00", 25)
	dashboard := readDashboardTest(t, pool, s)
	if len(dashboard.SalesByChannel) != 3 {
		t.Fatalf("dashboard channel breakdown must stay unchanged: %+v", dashboard.SalesByChannel)
	}
	for _, channel := range dashboard.SalesByChannel {
		if channel.Value == "salon" && (channel.Total != "208.00" || channel.Orders == nil || *channel.Orders != 17) {
			t.Fatalf("dashboard must match Sales with the attention filter: %+v", channel)
		}
	}
	req := httptest.NewRequest("GET", "/v1/admin/pos/orders?channel=sa", nil)
	req = req.WithContext(context.WithValue(ctx, scopeKey{}, s))
	rec := httptest.NewRecorder()
	api.listPOSOrders(rec, req)
	if rec.Code != 400 {
		t.Fatalf("partial text must not be accepted as an attention type: %d %s", rec.Code, rec.Body.String())
	}
}
