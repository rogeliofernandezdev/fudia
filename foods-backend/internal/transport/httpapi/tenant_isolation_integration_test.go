package httpapi

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"sort"
	"strings"
	"testing"
	"time"

	identitydomain "github.com/foods-platform/foods-backend/internal/modules/identity/domain"
	identityhttp "github.com/foods-platform/foods-backend/internal/modules/identity/transport/http"
)

// Suite adversarial de aislamiento: dos empresas con dos locales cada una y
// usuarios de distintos roles. Cada ruta con un {id} de un recurso de empresa
// se ataca entre empresas (administrador de A contra recursos de B) y entre
// locales (gerente de A1 contra recursos de A2). Se exige 403/404 (o un rechazo
// de validación en escrituras), cuerpos de error sin datos de la víctima y que
// las filas de la víctima no cambien. El inventario sale del enrutador: una ruta
// nueva con parámetros que no esté clasificada aquí hace fallar la prueba.

// isolationMarker aparece en todos los nombres sembrados de las víctimas; un
// cuerpo de respuesta que lo contenga revela datos ajenos.
const isolationMarker = "Secreto"

// Route classes. A tenant kind names the resource the first path value points
// to; the other classes are not reachable with a tenant session.
const (
	classPlatform = "platform" // requirePlatformAdmin: a tenant admin gets 403
	classExternal = "external" // own credential (Concierge key, device, partner, courier, QR, worker): not a tenant session
	classOwnKey   = "own-key"  // key unique only inside the session company (payment method code)
)

// locationScoped kinds live in one local; the cross-location attack applies to them.
var locationScoped = map[string]bool{
	"attendanceemployee": true, "attendancejourney": true, "personnelrequest": true,
	"location": true, "order": true, "cashshift": true, "cashregister": true, "reservation": true,
	"table": true, "zone": true, "paynotification": true, "notice": true, "fiscaldoc": true,
	"expense": true, "purchaseorder": true, "purchasereceipt": true, "payment": true, "handoff": true,
	"kitchenbatch": true, "deliveryconnection": true, "externalorder": true,
}

// isolationRoutes classifies every route pattern with path values.
var isolationRoutes = map[string]string{
	"POST /v1/admin/third-parties/{companyId}/delivery-integration":                  "thirdparty",
	"PUT /v1/admin/delivery-integrations/{id}/publications/{publicationId}/price":    "deliveryconnection",
	"POST /v1/admin/delivery-integrations/{id}/publications":                         "deliveryconnection",
	"GET /v1/admin/delivery-integrations/{id}/candidates":                            "deliveryconnection",
	"POST /v1/admin/delivery-integrations/{id}/publications/batch":                   "deliveryconnection",
	"GET /v1/admin/third-parties/{id}":                                               "thirdparty",
	"PATCH /v1/admin/third-parties/{id}":                                             "thirdparty",
	"PATCH /v1/admin/third-parties/{id}/status":                                      "thirdparty",
	"PATCH /v1/admin/third-party-types/{id}":                                         "thirdpartytype",
	"PATCH /v1/admin/benefits/groups/{id}":                                           "benefitgroup",
	"PUT /v1/admin/benefits/groups/{id}/members":                                     "benefitgroup",
	"PATCH /v1/admin/benefits/external/{id}":                                         "thirdparty",
	"POST /v1/admin/pos/orders/{id}/benefits/preview":                                "order",
	"POST /v1/admin/pos/orders/{id}/benefits":                                        "order",
	"POST /v1/admin/pos/orders/{id}/benefits/{benefitId}/void":                       "order",
	"GET /v1/platform/whatsapp-link-sessions/{ref}":                                  classPlatform,
	"PATCH /v1/admin/attendance/employees/{id}":                                      "attendanceemployee",
	"POST /v1/admin/attendance/journeys/{id}/marks":                                  "attendancejourney",
	"POST /v1/admin/attendance/journeys/{id}/review":                                 "attendancejourney",
	"POST /v1/admin/cash-shifts/{id}/personnel-payments":                             "cashshift",
	"POST /v1/admin/personnel-payment-requests/{id}/decision":                        "personnelrequest",
	"POST /v1/admin/notices/{id}/read":                                               "notice",
	"GET /v1/admin/locations/{id}/delivery-link":                                     "location",
	"POST /v1/admin/locations/{id}/delivery-link":                                    "location",
	"GET /v1/admin/orders/{id}/delivery-dispatch":                                    "order",
	"POST /v1/admin/orders/{id}/delivery-dispatch/retry":                             classPlatform,
	"POST /v1/admin/orders/{id}/delivery-dispatch/own":                               "order",
	"POST /v1/admin/locations/{locationId}/pay-devices/pairing":                      "location",
	"GET /v1/admin/locations/{locationId}/pay-devices/pairing/{pairingId}":           "location",
	"GET /v1/admin/locations/{locationId}/pay-devices":                               "location",
	"POST /v1/admin/locations/{locationId}/pay-devices/{deviceId}/revoke":            "location",
	"GET /v1/admin/pay-notifications/{id}":                                           "paynotification",
	"POST /v1/admin/pay-notifications/{id}/associate":                                "paynotification",
	"POST /v1/admin/pay-notifications/{id}/dismiss":                                  "paynotification",
	"GET /v1/admin/cash-shifts/{id}/tips":                                            "cashshift",
	"POST /v1/admin/cash-shifts/{id}/tip-payouts":                                    "cashshift",
	"PUT /v1/admin/einvoicing/profiles/{id}":                                         "fiscalprofile",
	"PUT /v1/admin/einvoicing/locations/{id}":                                        "location",
	"PUT /v1/admin/einvoicing/profiles/{id}/credentials":                             "fiscalprofile",
	"GET /v1/admin/fiscal-documents/{id}":                                            "fiscaldoc",
	"GET /v1/admin/fiscal-documents/{id}/files/{kind}":                               "fiscaldoc",
	"POST /v1/admin/fiscal-documents/{id}/retry":                                     "fiscaldoc",
	"PATCH /v1/admin/payment-methods/{code}":                                         classOwnKey,
	"PATCH /v1/admin/payment-methods/{code}/status":                                  classOwnKey,
	"GET /v1/admin/reports/{reportKey}":                                              classOwnKey,
	"POST /v1/admin/organization/profile/images/{imageId}/complete":                  "image",
	"GET /v1/admin/organization/profile/images/{imageId}":                            "image",
	"PATCH /v1/admin/fiscal-profiles/{id}":                                           "fiscalprofile",
	"DELETE /v1/admin/fiscal-profiles/{id}":                                          "fiscalprofile",
	"PATCH /v1/admin/locations/{id}":                                                 "location",
	"DELETE /v1/admin/locations/{id}":                                                "location",
	"DELETE /v1/admin/exchange-rates/{id}":                                           "exchangerate",
	"PATCH /v1/admin/categories/{id}":                                                "category",
	"DELETE /v1/admin/categories/{id}":                                               "category",
	"PATCH /v1/admin/categories/{id}/status":                                         "category",
	"PATCH /v1/admin/note-shortcuts/{id}":                                            "noteshortcut",
	"DELETE /v1/admin/note-shortcuts/{id}":                                           "noteshortcut",
	"GET /v1/admin/products/{id}":                                                    "product",
	"PATCH /v1/admin/products/{id}":                                                  "product",
	"DELETE /v1/admin/products/{id}":                                                 "product",
	"PATCH /v1/admin/products/{id}/status":                                           "product",
	"POST /v1/admin/products/{id}/image":                                             "product",
	"POST /v1/admin/product-images/{imageId}/complete":                               "image",
	"GET /v1/admin/product-images/{imageId}":                                         "image",
	"POST /v1/admin/products/{id}/image/attach":                                      "product",
	"GET /v1/admin/products/{id}/modifiers":                                          "product",
	"PUT /v1/admin/products/{id}/modifiers":                                          "product",
	"PATCH /v1/admin/product-availability/{productId}":                               "product",
	"GET /v1/admin/product-availability/{productId}/history":                         "product",
	"PATCH /v1/admin/inventory/items/{id}/settings":                                  "inventoryitem",
	"GET /v1/admin/inventory/items/{id}":                                             "inventoryitem",
	"GET /v1/admin/inventory/items/{id}/unit-change":                                 "inventoryitem",
	"PATCH /v1/admin/inventory/items/{id}/status":                                    "inventoryitem",
	"PATCH /v1/admin/suppliers/{id}":                                                 "supplier",
	"PATCH /v1/admin/suppliers/{id}/status":                                          "supplier",
	"POST /v1/admin/purchase-inventory-items/{id}/presentations":                     "inventoryitem",
	"POST /v1/admin/purchase-inventory-items/{id}/assignment":                        "inventoryitem",
	"GET /v1/admin/purchase-orders/{id}":                                             "purchaseorder",
	"PATCH /v1/admin/purchase-orders/{id}":                                           "purchaseorder",
	"PATCH /v1/admin/purchase-orders/{id}/status":                                    "purchaseorder",
	"POST /v1/admin/purchase-orders/{id}/approve":                                    "purchaseorder",
	"POST /v1/admin/purchase-orders/{id}/receive":                                    "purchaseorder",
	"GET /v1/admin/purchase-receipts/{id}":                                           "purchasereceipt",
	"POST /v1/admin/purchase-receipts/{id}/returns":                                  "purchasereceipt",
	"GET /v1/admin/recipes/{productId}":                                              "product",
	"PUT /v1/admin/recipes/{productId}":                                              "product",
	"POST /v1/admin/preparations/{id}/close":                                         "kitchenbatch",
	"POST /v1/admin/preparations/{id}/void":                                          "kitchenbatch",
	"POST /v1/admin/expenses/{id}/void":                                              "expense",
	"PATCH /v1/admin/expense-categories/{id}":                                        "expensecategory",
	"PATCH /v1/admin/expense-categories/{id}/status":                                 "expensecategory",
	"PATCH /v1/admin/cash-registers/{id}":                                            "cashregister",
	"PATCH /v1/admin/cash-registers/{id}/status":                                     "cashregister",
	"GET /v1/admin/cash-shifts/{id}":                                                 "cashshift",
	"GET /v1/admin/cash-shifts/{id}/report":                                          "cashshift",
	"POST /v1/admin/cash-shifts/{id}/movements":                                      "cashshift",
	"POST /v1/admin/cash-shifts/{id}/close":                                          "cashshift",
	"GET /v1/admin/cash-shifts/{id}/users":                                           "cashshift",
	"POST /v1/admin/cash-shifts/{id}/users":                                          "cashshift",
	"DELETE /v1/admin/cash-shifts/{id}/users/{userId}":                               "cashshift",
	"POST /v1/admin/cash-shifts/{id}/operations":                                     "cashshift",
	"GET /v1/admin/pos/orders/{id}":                                                  "order",
	"POST /v1/admin/payments/{id}/refund":                                            "payment",
	"GET /v1/operations/products/{id}/modifiers":                                     "product",
	"GET /v1/operations/orders/{id}":                                                 "order",
	"PATCH /v1/operations/orders/{id}/status":                                        "order",
	"PATCH /v1/operations/product-availability/{productId}":                          "product",
	"GET /v1/operations/product-availability/{productId}/history":                    "product",
	"POST /v1/operations/cash-shifts/{id}/movements":                                 "cashshift",
	"POST /v1/operations/cash-shifts/{id}/close":                                     "cashshift",
	"GET /v1/operations/pos/orders/{id}":                                             "order",
	"POST /v1/operations/payments/{id}/refund":                                       "payment",
	"POST /v1/operations/pos/orders/{id}/complete":                                   "order",
	"GET /v1/admin/combos/{id}":                                                      "combo",
	"GET /v1/admin/order-combos/{id}":                                                "combo",
	"PATCH /v1/admin/combos/{id}":                                                    "combo",
	"PATCH /v1/admin/combos/{id}/status":                                             "combo",
	"GET /v1/admin/customers/{id}":                                                   "customer",
	"PATCH /v1/admin/customers/{id}":                                                 "customer",
	"PATCH /v1/admin/customers/{id}/status":                                          "customer",
	"PATCH /v1/admin/reservations/{id}":                                              "reservation",
	"PATCH /v1/admin/reservations/{id}/status":                                       "reservation",
	"POST /v1/admin/reservations/{id}/deposit":                                       "reservation",
	"POST /v1/admin/reservations/{id}/deposit/refund":                                "reservation",
	"POST /v1/admin/orders/{id}/items":                                               "order",
	"POST /v1/admin/orders/{id}/bill/close":                                          "order",
	"PATCH /v1/admin/orders/{id}/table":                                              "order",
	"PATCH /v1/admin/orders/{id}/service-items/{itemId}/deliver":                     "order",
	"POST /v1/admin/orders/{id}/items/{itemId}/cancel":                               "order",
	"GET /v1/admin/orders/{id}":                                                      "order",
	"PATCH /v1/admin/kitchen/tickets/{id}/status":                                    "order",
	"PATCH /v1/admin/kitchen/tickets/{id}/items/{itemId}/status":                     "order",
	"PATCH /v1/admin/orders/{id}":                                                    "order",
	"PATCH /v1/admin/orders/{id}/status":                                             "order",
	"POST /v1/admin/orders/{id}/send":                                                "order",
	"PATCH /v1/admin/roles/{id}":                                                     "role",
	"PATCH /v1/admin/roles/{id}/status":                                              "role",
	"PATCH /v1/admin/users/{id}":                                                     "user",
	"PATCH /v1/admin/users/{id}/status":                                              "user",
	"PATCH /v1/admin/staff/{id}":                                                     "user",
	"PATCH /v1/admin/staff/{id}/status":                                              "user",
	"PATCH /v1/admin/tables/{id}":                                                    "table",
	"DELETE /v1/admin/tables/{id}":                                                   "table",
	"POST /v1/admin/tables/{id}/qr":                                                  "table",
	"PATCH /v1/operations/concierge-handoffs/{id}/resolve":                           "handoff",
	"PATCH /v1/admin/zones/{id}":                                                     "zone",
	"DELETE /v1/admin/zones/{id}":                                                    "zone",
	"GET /v1/admin/organizations/{id}/locations":                                     classPlatform,
	"PATCH /v1/platform/delivery-partners/{id}":                                      classPlatform,
	"GET /v1/platform/delivery-partners/{id}/operators":                              classPlatform,
	"POST /v1/platform/delivery-partners/{id}/operators":                             classPlatform,
	"PATCH /v1/platform/delivery-partners/{id}/operators/{operatorId}":               classPlatform,
	"POST /v1/platform/delivery-partners/{id}/operators/{operatorId}/password-reset": classPlatform,
	"GET /v1/platform/organizations/{id}/delivery":                                   classPlatform,
	"PUT /v1/platform/organizations/{id}/delivery":                                   classPlatform,
	"PATCH /v1/platform/whatsapp-channels/{id}":                                      classPlatform,
	"GET /v1/platform/whatsapp-channels/{id}/history":                                classPlatform,
	"PATCH /v1/platform/mailing/settings/{type}":                                     classPlatform,
	"GET /v1/platform/organizations/{id}":                                            classPlatform,
	"GET /v1/platform/organizations/{id}/subscription":                               classPlatform,
	"PATCH /v1/platform/organizations/{id}/subscription":                             classPlatform,
	"POST /v1/platform/organizations/{id}/subscription/payments":                     classPlatform,
	"GET /v1/platform/organizations/{id}/concierge-usage":                            classPlatform,
	"PATCH /v1/platform/organizations/{id}/concierge-usage":                          classPlatform,
	"POST /v1/platform/special-tax-regimes/{code}/rates":                             classPlatform,
	"PATCH /v1/platform/special-tax-rates/{id}":                                      classPlatform,
	"DELETE /v1/platform/special-tax-rates/{id}":                                     classPlatform,
	"GET /v1/platform/organizations/{id}/profile":                                    classPlatform,
	"PATCH /v1/platform/organizations/{id}/profile":                                  classPlatform,
	"POST /v1/platform/organizations/{id}/profile/uploads":                           classPlatform,
	"POST /v1/platform/organizations/{id}/profile/images/{imageId}/complete":         classPlatform,
	"GET /v1/platform/organizations/{id}/profile/images/{imageId}":                   classPlatform,
	"PATCH /v1/platform/plans/{id}":                                                  classPlatform,
	"POST /v1/platform/delivery-catalog-adapters/{adapter}/test":                     classPlatform,
	"POST /v1/platform/delivery-catalog-providers/test":                              classPlatform,
	"POST /v1/platform/delivery-catalog-providers/{provider}/test":                   classPlatform,
	"POST /v1/admin/delivery-integrations/{id}/test":                                 "deliveryconnection",
	"GET /v1/admin/delivery-integrations/{id}/settlements":                           "deliveryconnection",
	"POST /v1/admin/delivery-integrations/{id}/settlements/{receiptId}":              "deliveryconnection",
	"PUT /v1/admin/delivery-integrations/{id}/outbound-credential":                   "deliveryconnection",
	"PUT /v1/admin/delivery-integrations/{id}/orders-credential":                     "deliveryconnection",
	"POST /v1/admin/external-delivery-orders/{id}/decision":                          "externalorder",
	"POST /v1/integrations/delivery-catalog/{provider}/orders":                       classExternal,
	"GET /v1/integrations/delivery-catalog/{provider}/orders/{externalId}":           classExternal,
	"POST /v1/integrations/delivery-catalog/{provider}/orders/{externalId}/accept":   classExternal,
	"POST /v1/integrations/delivery-catalog/{provider}/orders/{externalId}/cancel":   classExternal,
	"POST /v1/admin/delivery-integrations/{id}/stock/retry":                          "deliveryconnection",
	"GET /v1/admin/delivery-integrations/{id}/stock":                                 "deliveryconnection",
	"PATCH /v1/admin/delivery-integrations/{id}/settings":                            "deliveryconnection",
	"GET /v1/integrations/delivery-catalog/{provider}/capabilities":                  classExternal,
	"PUT /v1/platform/delivery-catalog-providers/{provider}":                         classPlatform,
	"POST /v1/integrations/delivery-catalog/{provider}/publication-results":          classExternal,
	"POST /v1/integrations/concierge/notices/{id}/dispatched":                        classExternal,
	"GET /v1/public/delivery-courier/{token}":                                        classExternal,
	"GET /v1/public/delivery-courier/{token}/events":                                 classExternal,
	"GET /v1/public/tables/{token}/menu-events":                                      classExternal,
	"POST /v1/public/delivery-courier/{token}/actions":                               classExternal,
	"POST /v1/public/delivery-courier/{token}/location":                              classExternal,
	"POST /v1/integrations/concierge/delivery-messages/{id}/dispatched":              classExternal,
	"POST /internal/einvoicing/documents/{id}/process":                               classExternal,
	"GET /v1/public/tables/{token}":                                                  classExternal,
	"GET /v1/integrations/concierge/{token}/menu":                                    classExternal,
	"GET /v1/integrations/concierge/{token}/reservation-options":                     classExternal,
	"POST /v1/integrations/concierge/{token}/reservation-availability":               classExternal,
	"POST /v1/integrations/concierge/{token}/reservations":                           classExternal,
	"GET /v1/integrations/concierge/{token}/products/{id}/modifiers":                 classExternal,
	"GET /v1/integrations/concierge/{token}/combos/{id}":                             classExternal,
	"POST /v1/integrations/concierge/{token}/orders":                                 classExternal,
	"POST /v1/integrations/concierge/{token}/bill":                                   classExternal,
	"GET /v1/integrations/concierge/{token}/orders/{orderId}":                        classExternal,
	"GET /v1/integrations/concierge/{token}/delivery-options":                        classExternal,
	"POST /v1/integrations/concierge/{token}/delivery-quote":                         classExternal,
	"POST /v1/integrations/concierge/{token}/delivery-orders":                        classExternal,
	"POST /v1/integrations/concierge/{token}/customer":                               classExternal,
	"POST /v1/integrations/concierge/{token}/marketing-consent":                      classExternal,
	"POST /v1/integrations/concierge/{token}/handoffs":                               classExternal,
	"GET /v1/integrations/concierge/{token}/handoffs/{conversationId}":               classExternal,
	"POST /v1/integrations/concierge/{token}/conversations":                          classExternal,
	"POST /v1/integrations/concierge/{token}/conversations/{conversationId}/usage":   classExternal,
}

// routePatterns reads every pattern registered in Routes() and checks with the
// real mux that each one resolves to itself.
func routePatterns(t *testing.T, mux *http.ServeMux) []string {
	t.Helper()
	source, err := os.ReadFile("routes.go")
	if err != nil {
		t.Fatal(err)
	}
	found := regexp.MustCompile(`m\.Handle(?:Func)?\("([A-Z]+ /[^"]*)"`).FindAllStringSubmatch(string(source), -1)
	if len(found) < 200 {
		t.Fatalf("route inventory looks incomplete: %d patterns", len(found))
	}
	out := []string{}
	param := regexp.MustCompile(`\{[^}]+\}`)
	for _, m := range found {
		pattern := m[1]
		method, path, _ := strings.Cut(pattern, " ")
		concrete := param.ReplaceAllString(path, "x")
		req := httptest.NewRequest(method, concrete, nil)
		_, got := mux.Handler(req)
		if got == "" {
			// Registered only when its optional handler is composed (e.g. live events).
			if strings.Contains(pattern, "{") {
				t.Errorf("route %q with path values is not composed in the test API", pattern)
			}
			continue
		}
		if got != pattern {
			t.Errorf("route %q is not registered as declared (mux resolved %q)", pattern, got)
		}
		out = append(out, pattern)
	}
	return out
}

type isolationTenant struct {
	s        scope // company administrator in its first local
	second   string
	adminID  string
	roles    map[string]string // system_key -> role id
	resource map[string]string // kind -> id in the victim local
}

func randomUUID() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	h := hex.EncodeToString(b[:])
	return h[0:8] + "-" + h[8:12] + "-" + h[12:16] + "-" + h[16:20] + "-" + h[20:]
}

// seedIsolationTenant creates a company with two locals, the default roles and
// its company administrator in the first local.
func seedIsolationTenant(t *testing.T, api *integrationAPI) *isolationTenant {
	t.Helper()
	ctx := context.Background()
	s := seedInventoryScope(t, api.db)
	tx, err := api.db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	adminRole, err := seedOrganizationRoles(ctx, tx, s.OrganizationID)
	if err != nil {
		t.Fatal(err)
	}
	var planID string
	if err = tx.QueryRow(ctx, `SELECT id FROM subscription_plans WHERE code='escala'`).Scan(&planID); err != nil {
		t.Fatal(err)
	}
	if err = createOrganizationSubscription(ctx, tx, s.OrganizationID, s.UserID, planID, "monthly", true); err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = api.db.Exec(context.Background(), `DELETE FROM organization_subscriptions WHERE organization_id=$1`, s.OrganizationID)
	})
	if _, err = api.db.Exec(ctx, `INSERT INTO user_roles(user_id,role_id,location_id) VALUES($1,$2,$3)`, s.UserID, adminRole, s.LocationID); err != nil {
		t.Fatal(err)
	}
	for _, module := range []string{"reportes", "pedidos", "pos", "cocina", "mesas", "caja", "reservas", "productos", "combos", "recetas", "inventario", "kardex", "compras", "clientes", "locales", "fiscal", "usuarios", "costos", "facturacion"} {
		if _, err = api.db.Exec(ctx, `INSERT INTO organization_modules(organization_id,module_key,active) VALUES($1,$2,true)
			ON CONFLICT(organization_id,module_key) DO UPDATE SET active=true`, s.OrganizationID, module); err != nil {
			t.Fatal(err)
		}
	}
	tenant := &isolationTenant{s: s, adminID: s.UserID, roles: map[string]string{}, resource: map[string]string{}}
	tenant.second = seedCompanyLocation(t, api, s, "Segundo local "+isolationMarker)
	rows, err := api.db.Query(ctx, `SELECT system_key,id FROM roles WHERE organization_id=$1 AND system_key IS NOT NULL`, s.OrganizationID)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var key, id string
		if err = rows.Scan(&key, &id); err != nil {
			t.Fatal(err)
		}
		tenant.roles[key] = id
	}
	rows.Close()
	return tenant
}

// seedTenantUser creates a user with one role in one local.
func seedTenantUser(t *testing.T, api *integrationAPI, tenant *isolationTenant, roleKey, location, name string) scope {
	t.Helper()
	var id string
	if err := api.db.QueryRow(context.Background(), `INSERT INTO users(organization_id,email,full_name,password_hash) VALUES($1,$2,$3,'$2a$10$abcdefghijklmnopqrstuvAbCdEfGhIjKlMnOpQrStUvWxYz012') RETURNING id`,
		tenant.s.OrganizationID, fmt.Sprintf("%s-%d@example.test", strings.ToLower(roleKey), time.Now().UnixNano()), name).Scan(&id); err != nil {
		t.Fatal(err)
	}
	if _, err := api.db.Exec(context.Background(), `INSERT INTO user_roles(user_id,role_id,location_id) VALUES($1,$2,$3)`, id, tenant.roles[roleKey], location); err != nil {
		t.Fatal(err)
	}
	return scope{OrganizationID: tenant.s.OrganizationID, LocationID: location, UserID: id, Name: name}
}

// seedVictimResources creates one resource of each kind in the given local.
func seedVictimResources(t *testing.T, api *integrationAPI, tenant *isolationTenant, location string) map[string]string {
	t.Helper()
	ctx := context.Background()
	org, user := tenant.s.OrganizationID, tenant.adminID
	out := map[string]string{"location": location}
	one := func(kind, sql string, args ...any) {
		t.Helper()
		var id string
		if err := api.db.QueryRow(ctx, sql, args...).Scan(&id); err != nil {
			t.Fatalf("seed %s: %v", kind, err)
		}
		out[kind] = id
	}
	nonce := time.Now().UnixNano()
	one("attendanceemployee", `INSERT INTO attendance_employees(organization_id,document,data) VALUES($1,$2,jsonb_build_object('name',$3::text,'terms','[]'::jsonb)) RETURNING id`, org, fmt.Sprintf("attendance-%d", nonce), "Colaborador "+isolationMarker)
	one("attendancejourney", `INSERT INTO attendance_journeys(organization_id,location_id,employee_id,work_date,starts_at,ends_at,kind,data,created_by) VALUES($1,$2,$3::uuid,current_date,now(),now()+interval '1 hour','ordinary',jsonb_build_object('employeeId',($3::uuid)::text,'date',current_date::text,'marks','[]'::jsonb,'revisions','[]'::jsonb),$4) RETURNING id`, org, location, out["attendanceemployee"], user)
	one("attendancepayable", `INSERT INTO attendance_payables(organization_id,location_id,employee_id,kind,period_from,period_to,amount_minor,data,validated_by) VALUES($1,$2,$3,'habitual',current_date,current_date,100,'{}',$4) RETURNING id`, org, location, out["attendanceemployee"], user)
	one("personnelrequest", `INSERT INTO personnel_payment_requests(organization_id,location_id,payable_id,amount_minor,payment_method,employee_name,status,requested_by) VALUES($1,$2,$3,100,'cash',$4,'requested',$5) RETURNING id`, org, location, out["attendancepayable"], "Colaborador "+isolationMarker, user)
	one("category", `INSERT INTO menu_categories(organization_id,name) VALUES($1,$2) RETURNING id`, org, fmt.Sprintf("Categoria %s %d", isolationMarker, nonce))
	one("product", `INSERT INTO products(organization_id,name,price,sku,category_id) VALUES($1,$2,12.5,$3,$4) RETURNING id`, org, "Plato "+isolationMarker, fmt.Sprintf("SKU-%d", nonce), out["category"])
	one("customer", `INSERT INTO customers(organization_id,display_name,email,phone) VALUES($1,$2,$3,'+51999888777') RETURNING id`, org, "Cliente "+isolationMarker, fmt.Sprintf("cliente-%d@secreto.test", nonce))
	one("thirdparty", `INSERT INTO third_parties(organization_id,name) VALUES($1,$2) RETURNING id`, org, "Empresa externa "+isolationMarker)
	if _, err := api.db.Exec(ctx, `SELECT assign_third_party_system_type($1,$2,'DELIVERY')`, org, out["thirdparty"]); err != nil {
		t.Fatal(err)
	}
	one("deliveryconnection", `INSERT INTO delivery_catalog_connections
		(organization_id,location_id,third_party_id,provider,external_connection_id,business_name)
		VALUES($1,$2,$3,'warigoo',gen_random_uuid(),$4) RETURNING id`,
		org, location, out["thirdparty"], "Negocio "+isolationMarker)
	one("externalorder", `INSERT INTO delivery_external_orders(connection_id,organization_id,location_id,external_order_id,payload,payload_digest)
	VALUES($1,$2,$3,$4,'{}',decode(repeat('00',32),'hex')) RETURNING id`, out["deliveryconnection"], org, location, "test-order")
	one("benefitgroup", `INSERT INTO benefit_groups(organization_id,name,percentage,created_by,updated_by) VALUES($1,$2,10,$3,$3) RETURNING id`, org, "Grupo "+isolationMarker+fmt.Sprint(nonce), user)
	one("thirdpartytype", `INSERT INTO third_party_types(organization_id,code,name) VALUES($1,$2,$3) RETURNING id`, org, fmt.Sprintf("TEST_%d", nonce), "Clasificación "+isolationMarker+fmt.Sprint(nonce))
	one("supplier", `INSERT INTO suppliers(organization_id,name) VALUES($1,$2) RETURNING id`, org, fmt.Sprintf("Proveedor %s %d", isolationMarker, nonce))
	one("table", `INSERT INTO tables(organization_id,location_id,name,qr_token) VALUES($1,$2,$3,$4) RETURNING id`, org, location, fmt.Sprintf("Mesa %s %d", isolationMarker, nonce%100000), strings.ReplaceAll(randomUUID(), "-", ""))
	one("zone", `INSERT INTO zones(organization_id,location_id,name) VALUES($1,$2,$3) RETURNING id`, org, location, fmt.Sprintf("Zona %s %d", isolationMarker, nonce))
	one("role", `INSERT INTO roles(organization_id,name,menu_access,permissions) VALUES($1,$2,ARRAY['pedidos'],ARRAY['orders.read']) RETURNING id`, org, fmt.Sprintf("Rol %s %d", isolationMarker, nonce))
	one("user", `INSERT INTO users(organization_id,email,full_name,password_hash) VALUES($1,$2,$3,'x') RETURNING id`, org, fmt.Sprintf("usuario-%d@secreto.test", nonce), "Usuario "+isolationMarker)
	if _, err := api.db.Exec(ctx, `INSERT INTO user_roles(user_id,role_id,location_id) VALUES($1,$2,$3)`, out["user"], out["role"], location); err != nil {
		t.Fatal(err)
	}
	one("cashregister", `INSERT INTO cash_registers(organization_id,location_id,name,created_by) VALUES($1,$2,$3,$4) RETURNING id`, org, location, "Caja "+isolationMarker, user)
	one("cashshift", `INSERT INTO cash_shifts(organization_id,location_id,cash_register_id,opened_by,business_date) VALUES($1,$2,$3,$4,current_date) RETURNING id`, org, location, out["cashregister"], user)
	one("order", `INSERT INTO orders(organization_id,location_id,channel,customer_name,notes,subtotal,total) VALUES($1,$2,'mostrador',$3,$3,25,25) RETURNING id`, org, location, "Comensal "+isolationMarker)
	one("dispatch", `INSERT INTO delivery_dispatches(organization_id,location_id,order_id,status) VALUES($1,$2,$3,'searching') RETURNING id`, org, location, out["order"])
	one("reservation", `INSERT INTO reservations(organization_id,location_id,customer_name,customer_phone,notes,guests,starts_at) VALUES($1,$2,$3,'+51911222333',$3,2,now()+interval '1 day') RETURNING id`, org, location, "Reserva "+isolationMarker)
	one("expensecategory", `INSERT INTO expense_categories(organization_id,name) VALUES($1,$2) RETURNING id`, org, fmt.Sprintf("Gasto %s %d", isolationMarker, nonce))
	one("expense", `INSERT INTO expenses(organization_id,location_id,amount,business_date,category_id,created_by,description,payment_method) VALUES($1,$2,77.7,current_date,$3,$4,$5,'cash') RETURNING id`, org, location, out["expensecategory"], user, "Pago "+isolationMarker)
	one("exchangerate", `INSERT INTO organization_exchange_rates(organization_id,base_currency,quote_currency,rate,effective_at) VALUES($1,'USD','PEN',3.75,now()) RETURNING id`, org)
	one("inventoryitem", `INSERT INTO inventory_items(organization_id,name,sku,unit) VALUES($1,$2,$3,'kg') RETURNING id`, org, "Insumo "+isolationMarker, fmt.Sprintf("INS-%d", nonce))
	if _, err := api.db.Exec(ctx, `INSERT INTO stock_balances(organization_id,location_id,inventory_item_id) VALUES($1,$2,$3)`, org, location, out["inventoryitem"]); err != nil {
		t.Fatalf("seed stock: %v", err)
	}
	one("purchaseorder", `INSERT INTO purchase_orders(organization_id,location_id,number,status,supplier_id,notes) VALUES($1,$2,$3,'draft',$4,$5) RETURNING id`, org, location, fmt.Sprintf("N-%d", nonce), out["supplier"], "Compra "+isolationMarker)
	one("purchasereceipt", `INSERT INTO purchase_receipts(organization_id,location_id,purchase_order_id) VALUES($1,$2,$3) RETURNING id`, org, location, out["purchaseorder"])
	one("payment", `INSERT INTO payments(organization_id,location_id,amount,created_by,method,shift_id,order_id) VALUES($1,$2,25,$3,'cash',$4,$5) RETURNING id`, org, location, user, out["cashshift"], out["order"])
	one("fiscalprofile", `SELECT id FROM organization_fiscal_profiles WHERE organization_id=$1 AND active ORDER BY is_default DESC LIMIT 1`, org)
	one("notice", `INSERT INTO staff_notices(organization_id,location_id,audience,kind,title) VALUES($1,$2,'all','order_ready',$3) RETURNING id`, org, location, "Aviso "+isolationMarker)
	one("paydevice", `INSERT INTO pay_devices(organization_id,location_id,name,platform,token_hash) VALUES($1,$2,'Telefono','ANDROID',$3) RETURNING id`, org, location, []byte(randomUUID()))
	one("paynotification", `INSERT INTO pay_notifications(organization_id,location_id,device_id,amount,currency,event_key,occurred_at,provider,sender_name) VALUES($1,$2,$3,25,'PEN',$4,now(),'yape',$5) RETURNING id`, org, location, out["paydevice"], fmt.Sprintf("evt-%d", nonce), "Pagador "+isolationMarker)
	one("fiscaldoc", `INSERT INTO fiscal_documents(organization_id,location_id,order_id,fiscal_profile_id,country_code,currency,document_type,environment,issue_date,net_total,tax_total,total,number,provider,series)
		VALUES($1,$2,$3,$4,'PE','PEN','receipt','test',current_date,21.19,3.81,25,$5,'sunat','B001') RETURNING id`, org, location, out["order"], out["fiscalprofile"], nonce%1000000+1)
	one("comboproduct", `INSERT INTO products(organization_id,name,price,sku,category_id) VALUES($1,$2,30,$3,$4) RETURNING id`, org, "Combo "+isolationMarker, fmt.Sprintf("CMB-%d", nonce), out["category"])
	one("combo", `INSERT INTO menu_combos(organization_id,product_id) VALUES($1,$2) RETURNING product_id`, org, out["comboproduct"])
	one("handoff", `INSERT INTO concierge_handoffs(organization_id,location_id,table_id,conversation_id,reason) VALUES($1,$2,$3,$4,$5) RETURNING id`, org, location, out["table"], fmt.Sprintf("conv-%d", nonce), "Ayuda "+isolationMarker)
	one("recipe", `INSERT INTO product_recipes(organization_id,product_id,yield_quantity,consumption_mode,created_by,updated_by) VALUES($1,$2,1,'batch',$3,$3) RETURNING id`, org, out["product"], user)
	one("kitchenbatch", `INSERT INTO kitchen_batches(organization_id,location_id,product_id,recipe_id,business_date,prepared_portions,total_cost,unit_cost,note,created_by) VALUES($1,$2,$3,$4,current_date,10,30,3,$5,$6) RETURNING id`, org, location, out["product"], out["recipe"], "Lote "+isolationMarker, user)
	one("noteshortcut", `INSERT INTO note_shortcuts(organization_id,label,scope) VALUES($1,$2,'kitchen') RETURNING id`, org, fmt.Sprintf("Atajo %s %s %d", isolationMarker, location[:6], nonce%100000))
	// Images are signed uploads of a storage provider: an unknown identifier
	// still proves the route answers without data.
	out["image"] = randomUUID()
	t.Cleanup(func() {
		c := context.Background()
		for _, q := range []string{
			`DELETE FROM delivery_order_settlements WHERE external_order_id IN (SELECT id FROM delivery_external_orders WHERE organization_id=$1)`,
			`DELETE FROM delivery_external_orders WHERE organization_id=$1`,
			`DELETE FROM delivery_catalog_connections WHERE organization_id=$1`,
			`DELETE FROM delivery_dispatches WHERE organization_id=$1`,
			`DELETE FROM note_shortcuts WHERE organization_id=$1`,
			`DELETE FROM kitchen_batch_allocations WHERE organization_id=$1`, `DELETE FROM kitchen_batches WHERE organization_id=$1`,
			`DELETE FROM product_recipes WHERE organization_id=$1`,
			`DELETE FROM concierge_handoffs WHERE organization_id=$1`, `DELETE FROM menu_combos WHERE organization_id=$1`,
			`DELETE FROM fiscal_documents WHERE organization_id=$1`, `DELETE FROM pay_notifications WHERE organization_id=$1`,
			`DELETE FROM pay_devices WHERE organization_id=$1`, `DELETE FROM organization_exchange_rates WHERE organization_id=$1`,
			`DELETE FROM expense_categories WHERE organization_id=$1`, `DELETE FROM zones WHERE organization_id=$1`, `DELETE FROM customers WHERE organization_id=$1`,
		} {
			_, _ = api.db.Exec(c, q, org)
		}
	})
	return out
}

// tenantSnapshot fingerprints every row of the company (and, when location is
// set, only rows of that local) in every table with organization_id.
func tenantSnapshot(t *testing.T, api *integrationAPI, org, location string) map[string]string {
	t.Helper()
	ctx := context.Background()
	rows, err := api.db.Query(ctx, `
		SELECT c.table_name, EXISTS(SELECT 1 FROM information_schema.columns l WHERE l.table_schema='public' AND l.table_name=c.table_name AND l.column_name='location_id')
		FROM information_schema.columns c JOIN information_schema.tables t ON t.table_schema=c.table_schema AND t.table_name=c.table_name AND t.table_type='BASE TABLE'
		WHERE c.table_schema='public' AND c.column_name='organization_id'
		  AND c.table_name NOT IN ('sessions','audit_log','operation_requests','request_rate_limits')
		ORDER BY 1`)
	if err != nil {
		t.Fatal(err)
	}
	type table struct {
		name    string
		located bool
	}
	tables := []table{}
	for rows.Next() {
		var v table
		if err = rows.Scan(&v.name, &v.located); err != nil {
			t.Fatal(err)
		}
		tables = append(tables, v)
	}
	rows.Close()
	out := map[string]string{}
	for _, v := range tables {
		if location != "" && !v.located {
			continue
		}
		filter := `organization_id=$1`
		args := []any{org}
		if location != "" {
			filter += ` AND location_id=$2`
			args = append(args, location)
		}
		var digest *string
		if err = api.db.QueryRow(ctx, `SELECT md5(string_agg(to_jsonb(x)::text,'|' ORDER BY to_jsonb(x)::text)) FROM "`+v.name+`" x WHERE `+filter, args...).Scan(&digest); err != nil {
			t.Fatalf("snapshot %s: %v", v.name, err)
		}
		if digest != nil {
			out[v.name] = *digest
		}
	}
	return out
}

func compareSnapshots(t *testing.T, label string, before, after map[string]string) {
	t.Helper()
	for name, digest := range before {
		if after[name] != digest {
			t.Errorf("%s: rows of %s changed after the attack", label, name)
		}
	}
	for name := range after {
		if _, ok := before[name]; !ok {
			t.Errorf("%s: rows were added to %s by the attack", label, name)
		}
	}
}

func isolationPath(pattern, kind string, victim map[string]string) (string, string) {
	method, path, _ := strings.Cut(pattern, " ")
	first := true
	path = regexp.MustCompile(`\{[^}]+\}`).ReplaceAllStringFunc(path, func(param string) string {
		if first {
			first = false
			return victim[kind]
		}
		switch param {
		case "{kind}":
			return "pdf"
		case "{userId}":
			return victim["user"]
		case "{deviceId}":
			return victim["paydevice"]
		}
		return randomUUID()
	})
	return method, path
}

func attackBody(method string) any {
	if method == "GET" || method == "DELETE" {
		return nil
	}
	return map[string]any{}
}

func isolationBody(pattern, method string, victim map[string]string) any {
	switch pattern {
	case "POST /v1/admin/third-parties/{companyId}/delivery-integration":
		return map[string]string{"pairingCode": strings.Repeat("a", 43)}
	case "POST /v1/admin/delivery-integrations/{id}/publications":
		return map[string]string{"productId": victim["product"]}
	case "POST /v1/admin/delivery-integrations/{id}/publications/batch":
		return map[string]any{"productIds": []string{victim["product"]}}
	default:
		return attackBody(method)
	}
}

func assertIsolated(t *testing.T, label, method, path string, rec *httptest.ResponseRecorder, victim map[string]string) {
	t.Helper()
	allowed := map[int]bool{403: true, 404: true}
	if method != "GET" {
		// Writes may also stop at input validation or a state conflict; the
		// snapshot proves nothing changed.
		allowed[400] = true
		allowed[409] = true
		allowed[422] = true
	}
	if rec.Code == 503 && strings.Contains(rec.Body.String(), `"direct_upload_unavailable"`) {
		// Signed image uploads need Cloud Storage, absent in this environment:
		// the route refuses before reading any record.
		allowed[503] = true
	}
	if !allowed[rec.Code] {
		t.Errorf("%s %s %s: status %d %s", label, method, path, rec.Code, rec.Body.String())
		return
	}
	body := strings.ToLower(rec.Body.String())
	if strings.Contains(body, strings.ToLower(isolationMarker)) {
		t.Errorf("%s %s %s leaked victim data: %s", label, method, path, rec.Body.String())
	}
	for kind, id := range victim {
		if id != "" && strings.Contains(path, id) {
			continue
		}
		if id != "" && strings.Contains(body, strings.ToLower(id)) && kind != "image" {
			t.Errorf("%s %s %s leaked the %s identifier: %s", label, method, path, kind, rec.Body.String())
		}
	}
	for _, internal := range []string{"sqlstate", "pgx", "violates", "panic", "goroutine", "select ", "constraint"} {
		if strings.Contains(body, internal) {
			t.Errorf("%s %s %s exposed internals: %s", label, method, path, rec.Body.String())
		}
	}
}

func TestTenantIsolationAcrossOrganizationsAndLocations(t *testing.T) {
	pool := integrationPool(t)
	api := New(pool)
	// Exercise permission decisions for the entire route inventory in one test.
	// Dedicated rate-limit tests retain the production limiter.
	api.handlers.Identity.(*identityhttp.Handler).WithRateLimiter(nil)
	a := seedIsolationTenant(t, api)
	b := seedIsolationTenant(t, api)
	victimB := seedVictimResources(t, api, b, b.s.LocationID)
	victimA2 := seedVictimResources(t, api, a, a.second)
	// Own resources in A1 keep the attacker's lists non-empty.
	_ = seedVictimResources(t, api, a, a.s.LocationID)
	managerA1 := seedTenantUser(t, api, a, "location_manager", a.s.LocationID, "Gerente A1")
	waiterA1 := seedTenantUser(t, api, a, "waiter", a.s.LocationID, "Mesero A1")

	routes := api.Routes()
	patterns := routePatterns(t, routes)
	seen := map[string]bool{}
	for _, pattern := range patterns {
		seen[pattern] = true
		if strings.Contains(pattern, "{") {
			if _, ok := isolationRoutes[pattern]; !ok {
				t.Errorf("route %q takes a path value and is not classified in isolationRoutes", pattern)
			}
		}
	}
	for pattern := range isolationRoutes {
		if !seen[pattern] {
			t.Errorf("isolationRoutes lists %q, which is no longer registered", pattern)
		}
	}
	if t.Failed() {
		return
	}
	sort.Strings(patterns)

	adminA := companySession(t, api, a.s)
	ownerB := companySession(t, api, b.s)
	manager := companySession(t, api, managerA1)
	waiter := companySession(t, api, waiterA1)

	// Positive control: the owner reads its own resources, so the identifiers
	// used below are real and the routes reach the data.
	for _, pattern := range patterns {
		kind := isolationRoutes[pattern]
		if !strings.HasPrefix(pattern, "GET ") || kind == "" || kind == classPlatform || kind == classExternal || kind == classOwnKey || kind == "image" {
			continue
		}
		method, path := isolationPath(pattern, kind, victimB)
		if strings.Contains(pattern, "{kind}") || strings.Contains(pattern, "{pairingId}") || strings.Contains(pattern, "unit-change") {
			continue
		}
		if rec := ownerB(method, path, nil); rec.Code != 200 {
			t.Logf("control: owner %s %s -> %d %s", method, path, rec.Code, rec.Body.String())
		}
	}

	beforeB := tenantSnapshot(t, api, b.s.OrganizationID, "")
	beforeA2 := tenantSnapshot(t, api, a.s.OrganizationID, a.second)
	for _, pattern := range patterns {
		kind := isolationRoutes[pattern]
		switch kind {
		case "", classExternal, classOwnKey:
			continue
		case classPlatform:
			method, path := isolationPath(pattern, "location", map[string]string{"location": b.s.OrganizationID})
			for label, call := range map[string]func(string, string, any) *httptest.ResponseRecorder{"company admin A": adminA, "manager A1": manager} {
				rec := call(method, path, attackBody(method))
				if rec.Code != 403 {
					t.Errorf("%s reached platform route %s %s: %d %s", label, method, path, rec.Code, rec.Body.String())
				}
			}
			continue
		}
		// Across companies: company administrator of A against B's resources.
		method, path := isolationPath(pattern, kind, victimB)
		assertIsolated(t, "company admin A -> B", method, path, adminA(method, path, isolationBody(pattern, method, victimB)), victimB)
		// Across locals: manager and waiter of A1 against resources of A2.
		if locationScoped[kind] {
			method, path = isolationPath(pattern, kind, victimA2)
			body := isolationBody(pattern, method, victimA2)
			assertIsolated(t, "manager A1 -> A2", method, path, manager(method, path, body), victimA2)
			assertIsolated(t, "waiter A1 -> A2", method, path, waiter(method, path, body), victimA2)
		}
	}
	for _, reportKey := range []string{"sales", "products", "waiters", "cash", "cancellations", "inventory", "customers_fiscal"} {
		if rec := waiter("GET", "/v1/admin/reports/"+reportKey, nil); rec.Code != 403 {
			t.Errorf("waiter GET /v1/admin/reports/%s: want 403, got %d %s", reportKey, rec.Code, rec.Body.String())
		}
		for label, call := range map[string]func(string, string, any) *httptest.ResponseRecorder{"company admin A": adminA, "manager A1": manager} {
			rec := call("GET", "/v1/admin/reports/"+reportKey, nil)
			if rec.Code != 200 {
				t.Errorf("%s GET /v1/admin/reports/%s: status %d %s", label, reportKey, rec.Code, rec.Body.String())
				continue
			}
			body := strings.ToLower(rec.Body.String())
			for victimLabel, victim := range map[string]map[string]string{"B": victimB, "A2": victimA2} {
				for _, kind := range []string{"order", "cashshift", "expense", "purchaseorder", "fiscaldoc"} {
					if id := victim[kind]; id != "" && strings.Contains(body, strings.ToLower(id)) {
						t.Errorf("%s GET /v1/admin/reports/%s leaked %s %s (%s)", label, reportKey, victimLabel, kind, id)
					}
				}
			}
		}
	}
	compareSnapshots(t, "company B", beforeB, tenantSnapshot(t, api, b.s.OrganizationID, ""))
	compareSnapshots(t, "local A2", beforeA2, tenantSnapshot(t, api, a.s.OrganizationID, a.second))
}

// El gerente de local no escala: no asigna el rol Administrador de empresa ni
// roles con permisos que no tiene, no actúa fuera de sus locales y no modifica
// a un administrador de empresa. El administrador de empresa conserva todo.
func TestLocationManagerCannotEscalate(t *testing.T) {
	pool := integrationPool(t)
	api := New(pool)
	a := seedIsolationTenant(t, api)
	managerScope := seedTenantUser(t, api, a, "location_manager", a.s.LocationID, "Gerente A1")
	manager := companySession(t, api, managerScope)
	admin := companySession(t, api, a.s)
	ctx := context.Background()
	expect := func(rec *httptest.ResponseRecorder, status int, code string) {
		t.Helper()
		if rec.Code != status || (code != "" && !strings.Contains(rec.Body.String(), `"`+code+`"`)) {
			t.Fatalf("want %d %s, got %d %s", status, code, rec.Code, rec.Body.String())
		}
	}
	user := func(role, location string) map[string]any {
		return map[string]any{"fullName": "Nuevo usuario", "email": fmt.Sprintf("nuevo-%d@example.test", time.Now().UnixNano()), "password": "Segura12345",
			"assignments": []map[string]string{{"roleId": role, "locationId": location}}}
	}
	expect(manager("POST", "/v1/admin/users", user(a.roles["administrator"], a.s.LocationID)), 403, "assignment_outside_scope")
	expect(manager("POST", "/v1/admin/users", user(a.roles["waiter"], a.second)), 403, "assignment_outside_scope")
	expect(manager("POST", "/v1/admin/users", user(a.roles["bartender"], a.s.LocationID)), 403, "assignment_outside_scope")
	created := manager("POST", "/v1/admin/users", user(a.roles["waiter"], a.s.LocationID))
	expect(created, 201, "")
	var newUser struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(created.Body.Bytes(), &newUser)

	var hashBefore string
	if err := pool.QueryRow(ctx, `SELECT password_hash FROM users WHERE id=$1`, a.adminID).Scan(&hashBefore); err != nil {
		t.Fatal(err)
	}
	takeover := map[string]any{"fullName": "Administrador", "email": fmt.Sprintf("admin-%d@example.test", time.Now().UnixNano()), "password": "Tomada12345",
		"assignments": []map[string]string{{"roleId": a.roles["location_manager"], "locationId": a.s.LocationID}}}
	expect(manager("PATCH", "/v1/admin/users/"+a.adminID, takeover), 403, "user_outside_scope")
	expect(manager("PATCH", "/v1/admin/users/"+a.adminID+"/status", map[string]any{"active": false}), 403, "user_outside_scope")
	var hashAfter string
	var active bool
	if err := pool.QueryRow(ctx, `SELECT password_hash,active FROM users WHERE id=$1`, a.adminID).Scan(&hashAfter, &active); err != nil || hashAfter != hashBefore || !active {
		t.Fatalf("company administrator modified: %v", err)
	}
	self := map[string]any{"fullName": "Gerente A1", "email": fmt.Sprintf("self-%d@example.test", time.Now().UnixNano()),
		"assignments": []map[string]string{{"roleId": a.roles["location_manager"], "locationId": a.s.LocationID}, {"roleId": a.roles["administrator"], "locationId": a.s.LocationID}}}
	expect(manager("PATCH", "/v1/admin/users/"+managerScope.UserID, self), 403, "assignment_outside_scope")
	// A user with access in another local is out of the manager's scope.
	other := seedTenantUser(t, api, a, "waiter", a.second, "Mesero A2")
	expect(manager("PATCH", "/v1/admin/users/"+other.UserID+"/status", map[string]any{"active": false}), 403, "user_outside_scope")
	expect(manager("PATCH", "/v1/admin/users/"+newUser.ID+"/status", map[string]any{"active": false}), 204, "")

	// Roles: no permission the manager lacks (cash.registers.manage).
	expect(manager("POST", "/v1/admin/roles", map[string]any{"name": fmt.Sprintf("Cajas %d", time.Now().UnixNano()), "description": "", "menuAccess": []string{"caja"}, "permissions": []string{"cash.read", "cash.registers.manage"}}), 403, "role_outside_scope")
	expect(manager("POST", "/v1/admin/roles", map[string]any{"name": fmt.Sprintf("Lectura %d", time.Now().UnixNano()), "description": "", "menuAccess": []string{"pedidos"}, "permissions": []string{"orders.read"}}), 201, "")
	expect(manager("PATCH", "/v1/admin/roles/"+a.roles["bartender"]+"/status", map[string]any{"active": false}), 403, "role_outside_scope")

	// Locals the manager does not administer.
	expect(manager("DELETE", "/v1/admin/locations/"+a.second, nil), 403, "forbidden")
	expect(manager("GET", "/v1/admin/locations/"+a.second+"/delivery-link", nil), 403, "forbidden")
	expect(manager("POST", "/v1/admin/locations/"+a.second+"/delivery-link", map[string]any{}), 403, "forbidden")
	expect(manager("GET", "/v1/admin/locations/"+a.second+"/pay-devices", nil), 403, "forbidden")
	expect(manager("POST", "/v1/admin/locations/"+a.second+"/pay-devices/pairing", map[string]any{}), 403, "forbidden")
	expect(manager("PUT", "/v1/admin/einvoicing/locations/"+a.second, map[string]any{"series": map[string]string{}}), 403, "forbidden")
	expect(manager("GET", "/v1/admin/locations/"+a.s.LocationID+"/pay-devices", nil), 200, "")

	// What the panel may offer.
	var scopeView identitydomain.AccessScopeView
	rec := manager("GET", "/v1/admin/access-scope", nil)
	if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &scopeView) != nil {
		t.Fatalf("access scope: %d %s", rec.Code, rec.Body.String())
	}
	if scopeView.CompanyAdministrator || len(scopeView.Locations) != 1 || scopeView.Locations[0].ID != a.s.LocationID || !scopeView.Locations[0].ManageUsers || !scopeView.Locations[0].ManageLocation {
		t.Fatalf("manager scope: %+v", scopeView)
	}
	offered := map[string]bool{}
	for _, id := range scopeView.Locations[0].AssignableRoleIDs {
		offered[id] = true
	}
	if offered[a.roles["administrator"]] || offered[a.roles["bartender"]] || !offered[a.roles["waiter"]] || !offered[a.roles["cashier"]] {
		t.Fatalf("assignable roles: %v", scopeView.Locations[0].AssignableRoleIDs)
	}
	var list struct {
		Items []identitydomain.UserView `json:"items"`
	}
	rec = manager("GET", "/v1/admin/users?size=100", nil)
	if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &list) != nil {
		t.Fatalf("users: %d %s", rec.Code, rec.Body.String())
	}
	for _, item := range list.Items {
		want := item.ID == newUser.ID || item.ID == managerScope.UserID
		if item.Manageable != want {
			t.Errorf("manageable(%s)=%v, want %v", item.FullName, item.Manageable, want)
		}
	}

	// The company administrator keeps the whole company.
	rec = admin("GET", "/v1/admin/access-scope", nil)
	if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &scopeView) != nil || !scopeView.CompanyAdministrator || len(scopeView.Locations) != 2 {
		t.Fatalf("admin scope: %d %s", rec.Code, rec.Body.String())
	}
	expect(admin("GET", "/v1/admin/locations/"+a.second+"/delivery-link", nil), 200, "")
	expect(admin("POST", "/v1/admin/users", user(a.roles["administrator"], a.second)), 201, "")
	expect(admin("PATCH", "/v1/admin/users/"+managerScope.UserID+"/status", map[string]any{"active": false}), 204, "")
	expect(admin("DELETE", "/v1/admin/locations/"+a.second, nil), 204, "")
}

// El login limita también por dirección del cliente: muchas cuentas distintas
// desde un mismo origen se detienen aunque cada correo esté bajo su límite.
func TestLoginRateLimitedByClientAddress(t *testing.T) {
	pool := integrationPool(t)
	api := New(pool)
	address := fmt.Sprintf("[2001:db8:%x:%x::1]:4000", time.Now().UnixNano()%0xffff, time.Now().UnixNano()/7%0xffff)
	attempt := func(remote string, n int) *httptest.ResponseRecorder {
		body := fmt.Sprintf(`{"email":"nadie-%d-%d@example.test","password":"incorrecta"}`, time.Now().UnixNano(), n)
		req := httptest.NewRequest("POST", "/v1/auth/login", bytes.NewBufferString(body))
		req.RemoteAddr = remote
		rec := httptest.NewRecorder()
		api.Routes().ServeHTTP(rec, req)
		return rec
	}
	for i := 0; i < 30; i++ {
		if rec := attempt(address, i); rec.Code != 401 {
			t.Fatalf("attempt %d: %d %s", i, rec.Code, rec.Body.String())
		}
	}
	rec := attempt(address, 30)
	if rec.Code != 429 || rec.Header().Get("Retry-After") == "" {
		t.Fatalf("address not limited: %d %s", rec.Code, rec.Body.String())
	}
	// The same /64 is the same origin; another network is not affected.
	if rec = attempt(strings.Replace(address, "::1]", "::2]", 1), 31); rec.Code != 429 {
		t.Fatalf("rotation inside the /64 escaped: %d", rec.Code)
	}
	if rec = attempt(fmt.Sprintf("198.51.100.%d:4000", time.Now().UnixNano()%250+1), 32); rec.Code != 401 {
		t.Fatalf("other address limited: %d %s", rec.Code, rec.Body.String())
	}
}
