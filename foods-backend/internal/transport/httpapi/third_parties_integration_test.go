package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	benefits "github.com/foods-platform/foods-backend/internal/modules/billing/domain"
	"github.com/foods-platform/foods-backend/internal/modules/thirdparties/domain"
	"github.com/jackc/pgx/v5/pgconn"
)

func testJSON[T any](t *testing.T, response *httptest.ResponseRecorder) T {
	t.Helper()
	var value T
	if err := json.Unmarshal(response.Body.Bytes(), &value); err != nil {
		t.Fatalf("decode %s: %v", response.Body.String(), err)
	}
	return value
}

func TestThirdPartiesAdministrationPurchasingAndBenefits(t *testing.T) {
	f := benefitFixture(t)
	h := f.api.handlers.ThirdParties
	ctx := context.Background()
	if _, err := f.pool.Exec(ctx, `UPDATE roles SET permissions=permissions||ARRAY['third_parties.classify','purchases.read','purchases.manage','orders.read'] WHERE organization_id=$1`, f.s.OrganizationID); err != nil {
		t.Fatal(err)
	}

	classify := func(name string) domain.Classification {
		t.Helper()
		w := f.call(h.SaveClassification, "POST", fmt.Sprintf(`{"name":%q,"active":true}`, name), nil, "type-"+name)
		f.expect(w, 200)
		return testJSON[domain.Classification](t, w)
	}
	agreement, publicity := classify("CONVENIO"), classify("PUBLICIDAD")
	if _, err := f.pool.Exec(ctx, "UPDATE organizations SET country_code='CL' WHERE id=$1", f.s.OrganizationID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, "UPDATE locations SET fiscal_profile_id=(SELECT id FROM organization_fiscal_profiles WHERE organization_id=$1 AND country_code='PE') WHERE id=$2 AND organization_id=$1", f.s.OrganizationID, f.s.LocationID); err != nil {
		t.Fatal(err)
	}
	duplicate := f.call(h.SaveClassification, "POST", `{"name":" convenio ","active":true}`, nil, "duplicate-classification")
	f.expect(duplicate, 409)

	list := func(handler http.HandlerFunc, query url.Values) *httptest.ResponseRecorder {
		return f.call(func(w http.ResponseWriter, r *http.Request) {
			r.URL.RawQuery = query.Encode()
			handler(w, r)
		}, "GET", "", nil, "")
	}
	input := fmt.Sprintf(`{"name":"Consorcio Alameda","country":"CL","documentType":"TAX_ID","documentNumber":"001-23456789","typeIds":[%q,%q]}`, agreement.ID, publicity.ID)
	w := f.call(h.Save, "POST", input, nil, "consorcio")
	f.expect(w, 200)
	company := testJSON[domain.Company](t, w)
	if len(company.Types) != 2 || company.SupplierStatus != "" || company.DeliveryStatus != "" || company.Country != "PE" || company.Type != "RUC" || company.Number != "00123456789" {
		t.Fatalf("unexpected external company: %+v", company)
	}
	f.expect(f.call(h.Save, "POST", input, nil, "duplicate-document"), 409)
	withDifferentRUC := strings.Replace(input, "001-23456789", "01012345678", 1)
	results := make(chan int, 2)
	var pending sync.WaitGroup
	for _, key := range []string{"concurrent-a", "concurrent-b"} {
		pending.Add(1)
		go func(key string) {
			defer pending.Done()
			results <- f.call(h.Save, "POST", withDifferentRUC, nil, key).Code
		}(key)
	}
	pending.Wait()
	close(results)
	codes := map[int]int{}
	for code := range results {
		codes[code]++
	}
	if codes[200] != 1 || codes[409] != 1 {
		t.Fatalf("concurrent registration: %v", codes)
	}

	listed := list(h.Beneficiaries, url.Values{"q": {"Alameda"}, "typeId": {agreement.ID, publicity.ID}, "pageSize": {"1"}})
	f.expect(listed, 200)
	page := testJSON[domain.Page](t, listed)
	if page.Total != 2 || len(page.Items) != 1 {
		t.Fatalf("filter or pagination: %+v", page)
	}
	exact := list(h.List, url.Values{"country": {"CL"}, "documentType": {"TAX_ID"}, "documentNumber": {"001 23456789"}, "options": {"true"}})
	f.expect(exact, 200)
	matches := testJSON[domain.Page](t, exact)
	if matches.Total != 1 || matches.Items[0].ID != company.ID || matches.DefaultCountry != "PE" {
		t.Fatalf("exact fiscal lookup: %+v", matches)
	}

	prefix := list(h.List, url.Values{"documentPrefix": {"0012"}})
	f.expect(prefix, 200)
	prefixMatches := testJSON[domain.Page](t, prefix)
	if prefixMatches.Total != 1 || prefixMatches.Items[0].ID != company.ID {
		t.Fatalf("fiscal prefix lookup: %+v", prefixMatches)
	}
	f.expect(list(h.List, url.Values{"documentPrefix": {"001"}}), 400)

	benefitAPI := f.api.handlers.Benefits
	groupResponse := f.call(benefitAPI.Group, "POST", `{"name":"Convenios","percentage":"20","active":true}`, nil, "new-group")
	f.expect(groupResponse, 200)
	group := testJSON[benefits.BenefitGroup](t, groupResponse)
	association := fmt.Sprintf(`{"kind":"external","subjectId":%q,"groupId":%q,"active":true}`, company.ID, group.ID)
	memberResponse := f.call(benefitAPI.Member, "PUT", association, nil, "consorcio-benefit")
	f.expect(memberResponse, 200)
	member := testJSON[map[string]string](t, memberResponse)["id"]
	f.expect(f.call(benefitAPI.Member, "PUT", association, nil, "consorcio-retry"), 200)
	var profiles, members int
	if err := f.pool.QueryRow(ctx, `SELECT
		(SELECT count(*) FROM suppliers WHERE organization_id=$1 AND third_party_id=$2)
		+(SELECT count(*) FROM third_party_delivery_profiles WHERE organization_id=$1 AND third_party_id=$2),
		(SELECT count(*) FROM benefit_memberships WHERE organization_id=$1 AND third_party_id=$2)`, f.s.OrganizationID, company.ID).Scan(&profiles, &members); err != nil || profiles != 0 || members != 1 {
		t.Fatalf("administrative-only company: profiles=%d memberships=%d err=%v", profiles, members, err)
	}

	orderID, _ := benefitOrder(f)
	order := benefitDetail(f, orderID)
	discount := fmt.Sprintf(`{"kind":"discount","memberId":%q,"version":%q,"groupVersion":%q,"credentialVerified":true,"all":true}`, member, order.Order.Version, group.Version)
	f.expect(f.call(benefitAPI.Apply, "POST", discount, map[string]string{"id": orderID}, "company-discount"), 200)
	var savedParty, savedName string
	if err := f.pool.QueryRow(ctx, `SELECT third_party_id,beneficiary_name FROM order_benefits WHERE order_id=$1`, orderID).Scan(&savedParty, &savedName); err != nil || savedParty != company.ID || savedName != company.Name {
		t.Fatalf("benefit history: %q %q %v", savedParty, savedName, err)
	}

	w = f.call(f.api.handlers.Purchasing.CreateSupplier, "POST", fmt.Sprintf(`{"thirdPartyId":%q}`, company.ID), nil, "provider")
	f.expect(w, 201)
	supplier := testJSON[map[string]any](t, w)
	f.expect(f.call(f.api.handlers.Purchasing.CreateSupplier, "POST", fmt.Sprintf(`{"thirdPartyId":%q}`, company.ID), nil, "duplicate-provider"), 409)
	f.expect(f.call(f.api.handlers.Purchasing.UpdateSupplierStatus, "PATCH", `{"active":false}`, map[string]string{"id": supplier["id"].(string)}, ""), 204)
	if err := f.pool.QueryRow(ctx, `SELECT count(*) FROM benefit_memberships m JOIN third_parties p ON p.id=m.third_party_id AND p.organization_id=m.organization_id
		WHERE m.id=$1 AND m.active AND p.active`, member).Scan(&members); err != nil || members != 1 {
		t.Fatalf("profile status leaked: %d %v", members, err)
	}

	disableType := fmt.Sprintf(`{"name":"CONVENIO","active":false,"version":%q}`, agreement.Version)
	f.expect(f.call(h.SaveClassification, "PATCH", disableType, map[string]string{"id": agreement.ID}, "disable-type"), 200)
	unavailable := strings.Replace(input, "001-23456789", "00022222222", 1)
	f.expect(f.call(h.Save, "POST", unavailable, nil, "inactive-type"), 400)
	var partial bool
	if err := f.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM third_parties WHERE organization_id=$1 AND document_normalized='00022222222')`, f.s.OrganizationID).Scan(&partial); err != nil || partial {
		t.Fatalf("partial write: %t %v", partial, err)
	}

	first := f.s
	second := seedInventoryScope(t, f.pool)
	f.s = second
	f.expect(f.call(h.Detail, "GET", "", map[string]string{"id": company.ID}, ""), 403)
	f.s = first
	if _, err := f.pool.Exec(ctx, `INSERT INTO third_party_classifications(organization_id,third_party_id,type_id) VALUES($1,$2,$3)`, second.OrganizationID, company.ID, publicity.ID); err == nil {
		t.Fatal("cross-tenant classification passed persistence")
	} else {
		var dbErr *pgconn.PgError
		if !errors.As(err, &dbErr) || dbErr.Code != "23503" {
			t.Fatalf("unexpected constraint error: %v", err)
		}
	}

	detail := testJSON[domain.Company](t, f.call(h.Detail, "GET", "", map[string]string{"id": company.ID}, ""))
	off := fmt.Sprintf(`{"active":false,"version":%q}`, detail.Version)
	f.expect(f.call(h.Status, "PATCH", off, map[string]string{"id": company.ID}, "disable-external"), 200)
	f.expect(f.call(benefitAPI.Member, "PUT", association, nil, "inactive-company"), 409)
}

func TestThirdPartiesDeliveryReusesVerifiedSupplierAndRetainsHistory(t *testing.T) {
	f := benefitFixture(t)
	ctx := context.Background()
	if _, err := f.pool.Exec(ctx, `INSERT INTO organization_delivery_settings(organization_id,enabled) VALUES($1,true)`, f.s.OrganizationID); err != nil {
		t.Fatal(err)
	}
	var supplierID, identity string
	if err := f.pool.QueryRow(ctx, `INSERT INTO suppliers(organization_id,tax_id,name) VALUES($1,'00612345678','Warigoo histórica') RETURNING id,third_party_id`, f.s.OrganizationID).Scan(&supplierID, &identity); err != nil {
		t.Fatal(err)
	}
	phone := fmt.Sprintf("519%08d", time.Now().UnixNano()%100000000)
	delivery := f.api.handlers.Delivery
	response := f.call(delivery.CreatePartner, "POST", fmt.Sprintf(`{"name":"Warigoo","whatsappPhone":%q}`, phone), nil, "")
	f.expect(response, 201)
	partnerID := testJSON[map[string]any](t, response)["id"].(string)
	t.Cleanup(func() {
		_, _ = f.pool.Exec(ctx, `DELETE FROM third_party_delivery_profiles WHERE partner_id=$1`, partnerID)
		_, _ = f.pool.Exec(ctx, `DELETE FROM delivery_partners WHERE id=$1`, partnerID)
	})
	response = f.call(delivery.UpdatePartner, "PATCH", fmt.Sprintf(`{"name":"Warigoo","whatsappPhone":%q,"verifiedRuc":"00612345678"}`, phone), map[string]string{"id": partnerID}, "")
	f.expect(response, 200)
	var linked, savedSupplier, name string
	var count int
	if err := f.pool.QueryRow(ctx, `SELECT d.third_party_id,s.id,t.name,
		(SELECT count(*) FROM third_party_classifications c WHERE c.organization_id=d.organization_id AND c.third_party_id=d.third_party_id AND c.active)
	FROM third_party_delivery_profiles d JOIN third_parties t ON t.organization_id=d.organization_id AND t.id=d.third_party_id
	JOIN suppliers s ON s.organization_id=d.organization_id AND s.third_party_id=d.third_party_id
	WHERE d.organization_id=$1 AND d.partner_id=$2`, f.s.OrganizationID, partnerID).Scan(&linked, &savedSupplier, &name, &count); err != nil || linked != identity || savedSupplier != supplierID || name != "Warigoo histórica" || count != 2 {
		t.Fatalf("verified provider link: %s %s %q %d %v", linked, savedSupplier, name, count, err)
	}

	candidates := f.call(func(w http.ResponseWriter, r *http.Request) {
		r.URL.RawQuery = url.Values{"q": {"Warigoo"}}.Encode()
		f.api.handlers.ThirdParties.Beneficiaries(w, r)
	}, "GET", "", nil, "")
	f.expect(candidates, 200)
	listed := testJSON[domain.Page](t, candidates)
	if listed.Total != 1 || listed.Items[0].ID != identity {
		t.Fatalf("delivery beneficiary should appear once: %+v", listed)
	}
	benefit := f.api.handlers.Benefits
	response = f.call(benefit.Group, "POST", `{"name":"Centrales","percentage":"15","active":true}`, nil, "delivery-group")
	f.expect(response, 200)
	group := testJSON[benefits.BenefitGroup](t, response)
	f.expect(f.call(benefit.Member, "PUT", fmt.Sprintf(`{"kind":"external","subjectId":%q,"groupId":%q,"active":true}`, identity, group.ID), nil, "delivery-beneficiary"), 200)

	reversePhone := phone + "1"
	response = f.call(delivery.CreatePartner, "POST", fmt.Sprintf(`{"name":"Central primero","whatsappPhone":%q,"verifiedRuc":"00612345679"}`, reversePhone), nil, "")
	f.expect(response, 201)
	reversePartner := testJSON[map[string]any](t, response)["id"].(string)
	t.Cleanup(func() {
		_, _ = f.pool.Exec(ctx, `DELETE FROM delivery_partners WHERE id=$1`, reversePartner)
	})
	var reverseIdentity string
	if err := f.pool.QueryRow(ctx, `SELECT third_party_id FROM third_party_delivery_profiles WHERE organization_id=$1 AND partner_id=$2`, f.s.OrganizationID, reversePartner).Scan(&reverseIdentity); err != nil {
		t.Fatal(err)
	}
	response = f.call(f.api.handlers.Purchasing.CreateSupplier, "POST", fmt.Sprintf(`{"thirdPartyId":%q}`, reverseIdentity), nil, "reverse-provider")
	f.expect(response, 201)
	if err := f.pool.QueryRow(ctx, `SELECT count(*) FROM suppliers s JOIN third_party_delivery_profiles d USING (organization_id,third_party_id) WHERE s.organization_id=$1 AND d.partner_id=$2`, f.s.OrganizationID, reversePartner).Scan(&count); err != nil || count != 1 {
		t.Fatalf("delivery to provider: count=%d err=%v", count, err)
	}
}

func TestExternalCompanyMigrationReconcilesExistingRows(t *testing.T) {
	pool := integrationPool(t)
	ctx := context.Background()
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	_, err = tx.Exec(ctx, `
	CREATE SCHEMA external_company_migration;
	SET LOCAL search_path=external_company_migration;
	CREATE SEQUENCE async_signal_revision_seq;
	CREATE TABLE platform_countries(code char(2) PRIMARY KEY);
	INSERT INTO platform_countries VALUES ('PE'),('CL');
	CREATE TABLE organizations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),country_code char(2));
	CREATE TABLE users(id uuid PRIMARY KEY DEFAULT gen_random_uuid());
	CREATE TABLE roles(system_key text,permissions text[], menu_access text[]);
	CREATE TABLE suppliers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid,tax_id varchar(11),name text,email text,phone text,active boolean,UNIQUE(id,organization_id));
	CREATE TABLE organization_fiscal_profiles(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid,country_code char(2));
	CREATE TABLE locations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid,fiscal_profile_id uuid,active boolean);
	CREATE TABLE organization_delivery_settings(organization_id uuid UNIQUE,enabled boolean);
	CREATE TABLE delivery_partners(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text,active boolean);
	CREATE TABLE delivery_dispatches(organization_id uuid,accepted_partner_id uuid);
	CREATE TABLE delivery_dispatch_offers(organization_id uuid,partner_id uuid);
	CREATE TABLE delivery_failed_deliveries(organization_id uuid,partner_id uuid);
	CREATE TABLE benefit_memberships(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid,supplier_id uuid,employee_id uuid,customer_id uuid,
		CHECK(num_nonnulls(employee_id,supplier_id,customer_id)=1));
	CREATE TABLE order_benefits(organization_id uuid,membership_id uuid,beneficiary_name text);
	CREATE FUNCTION notify_live_change() RETURNS trigger AS $$ BEGIN RETURN NULL; END $$ LANGUAGE plpgsql;
	CREATE FUNCTION emit_live_change(text) RETURNS void AS $$ BEGIN RETURN; END $$ LANGUAGE plpgsql;
	WITH org AS (INSERT INTO organizations(country_code) VALUES('PE') RETURNING id),
		warigoo AS (INSERT INTO delivery_partners(name,active) VALUES('Warigoo',true) RETURNING id),
		sp AS (INSERT INTO suppliers(organization_id,tax_id,name,active) SELECT org.id,'11111111111','Proveedor legado',true FROM org RETURNING *),
		mem AS (INSERT INTO benefit_memberships(organization_id,supplier_id) SELECT organization_id,id FROM sp RETURNING *)
	INSERT INTO order_benefits SELECT organization_id,id,'Proveedor congelado' FROM mem;
	INSERT INTO suppliers(organization_id,name,active) SELECT id,'Sin documento',true FROM organizations;
	INSERT INTO delivery_dispatches SELECT o.id,p.id FROM organizations o CROSS JOIN delivery_partners p;
	WITH org AS (INSERT INTO organizations(country_code) VALUES('PE') RETURNING id)
	INSERT INTO suppliers(organization_id,tax_id,name,active) SELECT id,'11111111111','Proveedor de otra empresa',true FROM org;`)
	if err != nil {
		t.Fatal(err)
	}
	migration, err := os.ReadFile("../../../migrations/000197_external_companies.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, string(migration)); err != nil {
		t.Fatal(err)
	}
	var suppliers, parties, assignments, links, pending, history int
	err = tx.QueryRow(ctx, `SELECT
		(SELECT count(*) FROM suppliers WHERE third_party_id IS NOT NULL),
		(SELECT count(*) FROM third_parties),
		(SELECT count(*) FROM third_party_classifications),
		(SELECT count(*) FROM delivery_dispatches d JOIN third_party_delivery_profiles p ON p.organization_id=d.organization_id AND p.partner_id=d.accepted_partner_id),
		(SELECT count(*) FROM third_parties WHERE migration_note<>''),
		(SELECT count(*) FROM order_benefits b JOIN benefit_memberships m ON m.id=b.membership_id AND m.organization_id=b.organization_id
			WHERE b.third_party_id=m.third_party_id AND b.beneficiary_name='Proveedor congelado')`).Scan(&suppliers, &parties, &assignments, &links, &pending, &history)
	if err != nil || suppliers != 3 || parties != 4 || assignments != 4 || links != 1 || pending != 2 || history != 1 {
		t.Fatalf("reconciliation: suppliers=%d parties=%d assignments=%d delivery=%d pending=%d history=%d err=%v", suppliers, parties, assignments, links, pending, history, err)
	}
	if _, err = tx.Exec(ctx, `SELECT seed_third_party_types(id) FROM organizations`); err != nil {
		t.Fatal(err)
	}
	var types int
	if err = tx.QueryRow(ctx, `SELECT count(*) FROM third_party_types`).Scan(&types); err != nil || types != 4 {
		t.Fatalf("seed replay: %d %v", types, err)
	}
	reversal, err := os.ReadFile("../../../migrations/000197_external_companies.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, string(reversal)); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, `SELECT count(*) FROM suppliers`).Scan(&suppliers); err != nil || suppliers != 3 {
		t.Fatalf("rollback suppliers: %d %v", suppliers, err)
	}
}

func TestThirdPartyRequiresFiscalDocument(t *testing.T) {
	f := benefitFixture(t)
	h := f.api.handlers.ThirdParties
	for _, number := range []string{"", "   "} {
		input := fmt.Sprintf("{\"name\":\"Servicios Costa Verde\",\"documentNumber\":%q,\"confirmWithoutDocument\":true,\"typeIds\":[\"00000000-0000-0000-0000-000000000001\"]}", number)
		response := f.call(h.Save, "POST", input, nil, "without-document-"+number)
		f.expect(response, 400)
		if !strings.Contains(response.Body.String(), "documento fiscal") {
			t.Fatalf("unexpected error: %s", response.Body.String())
		}
	}
}
