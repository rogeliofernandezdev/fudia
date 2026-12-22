package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"strings"
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/infrastructure/postgres"
)

func TestDeliveryCatalogCandidatePages(t *testing.T) {
	db := integrationPool(t)
	api := New(db)
	owner := seedIsolationTenant(t, api)
	other := seedIsolationTenant(t, api)
	ctx := context.Background()
	org, loc := owner.s.OrganizationID, owner.s.LocationID
	insert := func(sql string, args ...any) string {
		t.Helper()
		var id string
		if err := db.QueryRow(ctx, sql, args...).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := db.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	providerA := "test-" + strings.ReplaceAll(randomUUID(), "-", "")[:20]
	providerB := "test-" + strings.ReplaceAll(randomUUID(), "-", "")[:20]
	for i, provider := range []string{providerA, providerB} {
		step := []int{10, 1}[i]
		exec(`INSERT INTO delivery_catalog_providers(code,name,api_origin,enabled,price_step_cents,key_version,nonce,encrypted_credentials)
		 VALUES($1,$1,'https://provider.example',true,$2,1,''::bytea,''::bytea)`, provider, step)
	}
	t.Cleanup(func() {
		_, _ = db.Exec(ctx, `DELETE FROM delivery_catalog_publications WHERE organization_id=$1`, org)
		_, _ = db.Exec(ctx, `DELETE FROM delivery_catalog_connections WHERE organization_id IN ($1,$2)`, org, other.s.OrganizationID)
		_, _ = db.Exec(ctx, `DELETE FROM delivery_catalog_providers WHERE code IN ($1,$2)`, providerA, providerB)
	})
	connect := func(organizationID, locationID, provider string) string {
		company := insert(`INSERT INTO third_parties(organization_id,name) VALUES($1,$2) RETURNING id`, organizationID, provider)
		exec(`SELECT assign_third_party_system_type($1,$2,'DELIVERY')`, organizationID, company)
		return insert(`INSERT INTO delivery_catalog_connections(organization_id,location_id,third_party_id,provider,external_connection_id,business_name)
		 VALUES($1,$2,$3,$4,gen_random_uuid(),'Restaurante') RETURNING id`, organizationID, locationID, company, provider)
	}
	a, b := connect(org, loc, providerA), connect(org, loc, providerB)
	foreign := connect(other.s.OrganizationID, other.s.LocationID, providerA)
	otherLocal := connect(org, owner.second, providerA)
	categoryA := insert(`INSERT INTO menu_categories(organization_id,name,sort_order) VALUES($1,'Fondos',1) RETURNING id`, org)
	categoryB := insert(`INSERT INTO menu_categories(organization_id,name,sort_order) VALUES($1,'Entradas',2) RETURNING id`, org)
	products := make([]string, 23)
	for i := range products {
		category, price := categoryA, "10.00"
		if i >= 15 {
			category = categoryB
		}
		if i == 0 {
			price = "10.05"
		}
		name := fmt.Sprintf("Plato %02d", i+1)
		products[i] = insert(`INSERT INTO products(organization_id,name,sku,price,category_id) VALUES($1,$2,$2,$3,$4) RETURNING id`, org, name, price, category)
	}
	exec(`INSERT INTO products(organization_id,name,sku,price,active) VALUES($1,'Plato inactivo','INACTIVE',10,false)`, org)
	exec(`INSERT INTO products(organization_id,name,sku,price) VALUES($1,'Plato ajeno','OTHER',10)`, other.s.OrganizationID)
	for _, connection := range []string{a, b} {
		exec(`INSERT INTO delivery_catalog_publications(connection_id,organization_id,location_id,product_id,name,app_price,is_available,status)
		 VALUES($1,$2,$3,$4,'Plato publicado',10,true,'published'),($1,$2,$3,$5,'Plato pendiente',10,true,'pending')`, connection, org, loc, products[1], products[2])
	}
	request := companySession(t, api, owner.s)
	read := func(values url.Values) domain.CandidatePage {
		t.Helper()
		values["connectionId"] = []string{a, b}
		response := request("GET", "/v1/admin/delivery-integrations/candidates?"+values.Encode(), nil)
		var result domain.CandidatePage
		if response.Code != 200 || json.Unmarshal(response.Body.Bytes(), &result) != nil {
			t.Fatalf("read candidate page: %d %s", response.Code, response.Body)
		}
		return result
	}
	first := read(url.Values{})
	if len(first.Items) != 10 || !first.HasMore || first.Page != 1 || first.Items[0].ProductID != products[0] || len(first.Items[0].Destinations) != 2 {
		t.Fatalf("invalid first page: %+v", first)
	}
	for _, destination := range first.Items[0].Destinations {
		if !destination.Eligible {
			t.Fatalf("simple product must be eligible to configure delivery price: %+v", destination)
		}
	}
	for _, destination := range first.Items[1].Destinations {
		if destination.PublicationID == "" || destination.AppPrice != "10.00" || destination.Status != domain.Published {
			t.Fatalf("published destination must include publication id and delivery price: %+v", destination)
		}
	}
	second := read(url.Values{"page": {"2"}})
	third := read(url.Values{"page": {"3"}})
	if len(second.Items) != 10 || !second.HasMore || second.Items[0].ProductID != products[10] || len(third.Items) != 3 || third.HasMore {
		t.Fatal("pagination did not preserve ordering and final page")
	}
	filtered := read(url.Values{"categoryId": {categoryB}, "q": {"PLATO"}})
	if len(filtered.Items) != 8 || filtered.HasMore || filtered.Items[0].ProductID != products[15] {
		t.Fatal("category and search filters must apply before pagination")
	}
	published := read(url.Values{"status": {"published"}})
	if len(published.Items) != 1 || published.Items[0].ProductID != products[1] {
		t.Fatal("published filter lost provider states")
	}
	unpublished := read(url.Values{"status": {"unpublished"}, "q": {"Plato 0"}})
	if len(unpublished.Items) != 7 || unpublished.Items[0].ProductID != products[0] {
		t.Fatalf("publication eligibility filter: %+v", unpublished.Items)
	}
	for _, connection := range []string{foreign, otherLocal} {
		values := url.Values{"connectionId": {a, connection}}
		if response := request("GET", "/v1/admin/delivery-integrations/candidates?"+values.Encode(), nil); response.Code != 404 {
			t.Fatalf("mixed tenant or location was not rejected: %d", response.Code)
		}
	}
	legacy := request("GET", "/v1/admin/delivery-integrations/"+a+"/candidates", nil)
	var legacyPage domain.CandidateList
	if legacy.Code != 200 || json.Unmarshal(legacy.Body.Bytes(), &legacyPage) != nil || len(legacyPage.Items) != 10 || !legacyPage.HasMore {
		t.Fatalf("legacy connection route is not paginated: %d %s", legacy.Code, legacy.Body)
	}

	// New rows and previously confirmed rows must both appear in the batch
	// response. The response must also reflect a failed row's new pending status.
	repo := postgres.New(db)
	input := []domain.Publication{
		{ProductID: products[3], Name: "Pasta Carbonada", AppPrice: "10.00", IsAvailable: true},
		{ProductID: products[4], Name: "Plato del día", AppPrice: "11.00", IsAvailable: true},
		{ProductID: products[1], Name: "Plato ya publicado", AppPrice: "15.00", IsAvailable: true},
	}
	batch, err := repo.PutPublications(ctx, owner.s, a, input)
	if err != nil || len(batch) != len(input) {
		t.Fatalf("batch must return every requested publication: %+v %v", batch, err)
	}
	byProduct := map[string]domain.Publication{}
	for _, item := range batch {
		byProduct[item.ProductID] = item
	}
	carbonada := byProduct[products[3]]
	if carbonada.ID == "" || carbonada.Status != domain.Pending || carbonada.AppPrice != "10.00" || byProduct[products[4]].Status != domain.Pending || byProduct[products[1]].Status != domain.Published || byProduct[products[1]].AppPrice != "10.00" {
		t.Fatalf("unexpected batch results: %+v", batch)
	}
	var queued bool
	if err := db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM async_signals WHERE channel='delivery_catalog' AND scope=$1)`, carbonada.ID).Scan(&queued); err != nil || !queued {
		t.Fatalf("new publication did not enqueue its delivery: %v %v", queued, err)
	}
	exec(`UPDATE delivery_catalog_publications SET status='failed' WHERE id=$1`, carbonada.ID)
	retry, err := repo.PutPublications(ctx, owner.s, a, input[:1])
	if err != nil || len(retry) != 1 || retry[0].ID != carbonada.ID || retry[0].Status != domain.Pending {
		t.Fatalf("retry must return the updated publication with its original identity: %+v %v", retry, err)
	}
}
