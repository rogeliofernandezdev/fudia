package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestRecipePricingSettingsPersistForCompanyAndPreserveMenuPrices(t *testing.T) {
	pool := integrationPool(t)
	ctx := context.Background()
	s, other := seedInventoryScope(t, pool), seedInventoryScope(t, pool)
	api := New(pool)
	var roleID string
	if err := pool.QueryRow(ctx, `INSERT INTO roles(organization_id,name,permissions) VALUES($1,'Configuración de prueba',ARRAY['organizations.manage','menu.read']) RETURNING id`, s.OrganizationID).Scan(&roleID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO user_roles(user_id,role_id,location_id) VALUES($1,$2,$3)`, s.UserID, roleID, s.LocationID); err != nil {
		t.Fatal(err)
	}
	var productID string
	if err := pool.QueryRow(ctx, `INSERT INTO products(organization_id,name,sku,price) VALUES($1,'Plato de prueba','pricing-test',20) RETURNING id`, s.OrganizationID).Scan(&productID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO organization_fiscal_profiles(organization_id,country_code,currency,currency_symbol,currency_position,currency_decimals,tax_name,tax_rate,is_default) VALUES($1,'PE','PEN','S/','before',2,'IGV',0.18,true) ON CONFLICT(organization_id,country_code) DO NOTHING`, s.OrganizationID); err != nil {
		t.Fatal(err)
	}
	var itemID, recipeID string
	if err := pool.QueryRow(ctx, `INSERT INTO inventory_items(organization_id,sku,name,unit) VALUES($1,'pricing-meat','Carne','kg') RETURNING id`, s.OrganizationID).Scan(&itemID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO stock_balances(organization_id,location_id,inventory_item_id,quantity,average_unit_cost) VALUES($1,$2,$3,1,20)`, s.OrganizationID, s.LocationID, itemID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO product_recipes(organization_id,product_id,yield_quantity) VALUES($1,$2,2) RETURNING id`, s.OrganizationID, productID).Scan(&recipeID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO product_recipe_items(organization_id,recipe_id,inventory_item_id,quantity,waste_percent) VALUES($1,$2,$3,0.2,10)`, s.OrganizationID, recipeID, itemID); err != nil {
		t.Fatal(err)
	}
	checkSuggested := func(actor scope, want string) {
		t.Helper()
		req := httptest.NewRequest("GET", "/v1/admin/recipes", nil)
		req = req.WithContext(context.WithValue(ctx, scopeKey{}, actor))
		rec := httptest.NewRecorder()
		api.listRecipes(rec, req)
		var page struct {
			Items []struct{ SuggestedPrice *string }
		}
		if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &page) != nil || len(page.Items) != 1 {
			t.Fatalf("recipe list: %d %s", rec.Code, rec.Body.String())
		}
		got := page.Items[0].SuggestedPrice
		if want == "" {
			if got != nil {
				t.Fatalf("missing local costs must not suggest a price: %s", *got)
			}
			return
		}
		if got == nil || !strings.HasPrefix(*got, want) {
			t.Fatalf("suggested price: %v want %s", got, want)
		}
	}
	checkSuggested(s, "6.35")
	call := func(actor scope, method, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, "/v1/admin/recipes/pricing-settings", strings.NewReader(body))
		req = req.WithContext(context.WithValue(ctx, scopeKey{}, actor))
		rec := httptest.NewRecorder()
		if method == "GET" {
			api.getRecipePricingSettings(rec, req)
		} else {
			api.requirePermission("organizations.manage", http.HandlerFunc(api.saveRecipePricingSettings)).ServeHTTP(rec, req)
		}
		return rec
	}
	read := func(actor scope, want float64) {
		t.Helper()
		rec := call(actor, "GET", "")
		var result struct{ FoodCostPercent float64 }
		if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &result) != nil || result.FoodCostPercent != want {
			t.Fatalf("read percentage: %d %s, want %v", rec.Code, rec.Body.String(), want)
		}
	}
	read(s, 35)
	if rec := call(s, "PUT", `{"foodCostPercent":40}`); rec.Code != 200 {
		t.Fatalf("save percentage: %d %s", rec.Code, rec.Body.String())
	}
	read(s, 40)
	checkSuggested(s, "5.56")
	read(other, 35)
	// The setting belongs to the company even when reading from another location.
	var locationID string
	if err := pool.QueryRow(ctx, `INSERT INTO locations(organization_id,name,code) VALUES($1,'Segunda sede','pricing-second') RETURNING id`, s.OrganizationID).Scan(&locationID); err != nil {
		t.Fatal(err)
	}
	sameCompany := s
	sameCompany.LocationID = locationID
	read(sameCompany, 40)
	checkSuggested(sameCompany, "")
	for _, body := range []string{`{}`, `{"foodCostPercent":0}`, `{"foodCostPercent":101}`, `{"foodCostPercent":-1}`, `{"foodCostPercent":35.555}`} {
		if rec := call(s, "PUT", body); rec.Code != 400 {
			t.Fatalf("invalid percentage: %d %s", rec.Code, rec.Body.String())
		}
	}
	if rec := call(other, "PUT", `{"foodCostPercent":30}`); rec.Code != 403 {
		t.Fatalf("write without management permission: %d %s", rec.Code, rec.Body.String())
	}
	read(s, 40)
	read(other, 35)
	var price float64
	if err := pool.QueryRow(ctx, `SELECT price::float8 FROM products WHERE id=$1`, productID).Scan(&price); err != nil || price != 20 {
		t.Fatalf("menu price changed: %v %v", price, err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO organization_modules(organization_id,module_key,active) VALUES($1,'recetas',false) ON CONFLICT(organization_id,module_key) DO UPDATE SET active=false`, s.OrganizationID); err != nil {
		t.Fatal(err)
	}
	if rec := call(s, "PUT", `{"foodCostPercent":30}`); rec.Code != 403 {
		t.Fatalf("disabled recipes: %d %s", rec.Code, rec.Body.String())
	}
}
