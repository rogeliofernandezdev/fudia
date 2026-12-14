package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	conciergeapp "github.com/foods-platform/foods-backend/internal/modules/concierge/application"
	conciergedomain "github.com/foods-platform/foods-backend/internal/modules/concierge/domain"
	conciergepg "github.com/foods-platform/foods-backend/internal/modules/concierge/infrastructure/postgres"
	noticepg "github.com/foods-platform/foods-backend/internal/modules/notifications/infrastructure/postgres"
	platformapp "github.com/foods-platform/foods-backend/internal/modules/platformadmin/application"
	platformdomain "github.com/foods-platform/foods-backend/internal/modules/platformadmin/domain"
	platformpg "github.com/foods-platform/foods-backend/internal/modules/platformadmin/infrastructure/postgres"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
)

func TestWebDeliveryCustomerMilestones(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	work := database.NewUnitOfWork(pool)
	t.Setenv("FUDIA_CONCIERGE_API_KEY", "concierge-test-key")
	t.Setenv("FUDIA_CONCIERGE_LEGACY_AUTH", "true")
	const country, conversation, recipient = "WZ", "web-delivery-milestones", "web-private-recipient"
	if _, err := pool.Exec(ctx, `INSERT INTO platform_countries(code,name,default_currency) VALUES($1,'Prueba avisos web','PEN')`, country); err != nil {
		t.Fatal(err)
	}
	platform := platformapp.New(platformpg.New(pool), work, nil, nil, nil, nil, nil).WithWhatsApp(&verifiedWhatsApp{state: "connected"})
	channel, err := platform.CreateChannel(ctx, s, platformdomain.PlatformWhatsAppChannelInput{CountryCode: country, Provider: platformdomain.FudiaWeb, DisplayName: "Chat de prueba", Active: true})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, `DELETE FROM customer_notices WHERE organization_id=$1`, s.OrganizationID)
		_, _ = pool.Exec(ctx, `DELETE FROM concierge_conversation_origins WHERE organization_id=$1`, s.OrganizationID)
		_, _ = pool.Exec(ctx, `DELETE FROM platform_whatsapp_channel_history WHERE channel_id=$1`, channel.ID)
		_, _ = pool.Exec(ctx, `DELETE FROM platform_whatsapp_channels WHERE id=$1`, channel.ID)
		_, _ = pool.Exec(ctx, `DELETE FROM platform_whatsapp_routes WHERE country_code=$1`, country)
		_, _ = pool.Exec(ctx, `DELETE FROM platform_countries WHERE code=$1`, country)
	})
	tx, err := work.Begin(ctx, unitofwork.Options{})
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	err = conciergepg.NewUsage(pool).RecordConversationOrigin(tx.Context(), conciergeapp.QRContext{Scope: s, CountryCode: country}, conciergedomain.ConversationInput{
		ConversationID: conversation, ChannelKey: channel.RoutingKey, Recipient: recipient, ProviderKey: "web:" + country,
		Identity: conciergedomain.CustomerIdentity{Provider: platformdomain.FudiaWeb, Subject: "web-delivery-visitor"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	seed := func(query string, args ...any) string {
		t.Helper()
		var id string
		if err := pool.QueryRow(ctx, query, args...).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	kitchen := seed(`INSERT INTO products(organization_id,sku,name,price,product_type,quantity_control,service_destination) VALUES($1,'WEB-FOOD','Plato de prueba',20,'prepared','none','kitchen') RETURNING id`, s.OrganizationID)
	bar := seed(`INSERT INTO products(organization_id,sku,name,price,product_type,quantity_control,service_destination) VALUES($1,'WEB-DRINK','Bebida de prueba',10,'prepared','none','bar') RETURNING id`, s.OrganizationID)
	token := seed(`INSERT INTO tables(organization_id,location_id,name,seats,qr_token,active,qr_enabled) VALUES($1,$2,'Mesa prueba',2,md5(random()::text),true,true) RETURNING qr_token`, s.OrganizationID, s.LocationID)
	if _, err := pool.Exec(ctx, `UPDATE locations SET latitude=-12.04,longitude=-77.03 WHERE id=$1`, s.LocationID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `WITH tiers AS (INSERT INTO delivery_fee_tiers(organization_id,location_id,max_distance_km,fee) VALUES($1,$2,5,5)) INSERT INTO organization_modules(organization_id,module_key,active) VALUES($1,'whatsapp_bot',true) ON CONFLICT(organization_id,module_key) DO UPDATE SET active=true`, s.OrganizationID, s.LocationID); err != nil {
		t.Fatal(err)
	}
	body := fmt.Sprintf(`{"fulfillment":"delivery","customerName":"Ana Quispe","customerPhone":"51999999999","conversationId":%q,"requestId":%q,"address":"Dirección de prueba","latitude":-12.04,"longitude":-77.03,"quotedFee":"5.00","items":[{"productId":%q,"qty":1},{"productId":%q,"qty":1}]}`, conversation, fmt.Sprintf("web-delivery-%d", time.Now().UnixNano()), kitchen, bar)
	req := httptest.NewRequest("POST", "/v1/integrations/concierge/"+token+"/delivery-orders", strings.NewReader(body))
	req.Header.Set("X-Fudia-Concierge-Key", "concierge-test-key")
	rec := httptest.NewRecorder()
	api.Routes().ServeHTTP(rec, req)
	var created order
	if rec.Code != 201 || json.Unmarshal(rec.Body.Bytes(), &created) != nil {
		t.Fatalf("create web delivery: %d %s", rec.Code, rec.Body.String())
	}
	count := func(kind string) int {
		t.Helper()
		var n int
		if err := pool.QueryRow(ctx, `SELECT count(*) FROM customer_notices WHERE order_id=$1 AND kind=$2`, created.ID, kind).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	if count("order_sent") != 0 || count("order_ready") != 0 {
		t.Fatal("saving a web delivery must not announce preparation")
	}
	sendBotOrder(t, api, s, created.ID)
	if count("order_sent") != 1 {
		t.Fatal("sending a web delivery must announce preparation once")
	}
	for _, destination := range []string{"kitchen", "bar"} {
		r := httptest.NewRequest("GET", "/v1/admin/kitchen/tickets?destination="+destination, nil)
		w := httptest.NewRecorder()
		api.listKitchenTickets(w, r.WithContext(context.WithValue(ctx, scopeKey{}, s)))
		var page struct {
			Items []struct{ ID, OrderID string }
		}
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &page) != nil {
			t.Fatalf("kitchen tickets: %d %s", w.Code, w.Body.String())
		}
		found := false
		for _, ticket := range page.Items {
			if ticket.OrderID != created.ID {
				continue
			}
			found = true
			for _, status := range []string{"preparando", "listo"} {
				r = httptest.NewRequest(http.MethodPatch, "/", strings.NewReader(fmt.Sprintf(`{"status":%q}`, status)))
				r.SetPathValue("id", ticket.ID)
				w = httptest.NewRecorder()
				api.updateKitchenTicketStatus(w, r.WithContext(context.WithValue(ctx, scopeKey{}, s)))
				if w.Code != 204 {
					t.Fatalf("%s %s: %d %s", destination, status, w.Code, w.Body.String())
				}
			}
		}
		if !found || (destination == "kitchen" && count("order_ready") != 0) {
			t.Fatal("ready must wait for every preparation station")
		}
	}
	if count("order_sent") != 1 || count("order_ready") != 1 {
		t.Fatal("web delivery must announce preparation and ready once each")
	}
	notices, err := noticepg.New(pool).ClaimCustomer(ctx, 50)
	if err != nil {
		t.Fatal(err)
	}
	var found int
	for _, notice := range notices {
		if notice.OrderID != created.ID {
			continue
		}
		found++
		if notice.Fulfillment != "delivery" || notice.RoutingKey != channel.RoutingKey || notice.Recipient != recipient {
			t.Fatalf("milestone must return to original web chat: %+v", notice)
		}
	}
	if found != 2 {
		t.Fatalf("claim both web delivery milestones: %d", found)
	}
}
