package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/identity/infrastructure/credentials"
	"github.com/foods-platform/foods-backend/internal/platform/asyncsignals"
	"github.com/foods-platform/foods-backend/internal/platform/livestate"
	"github.com/foods-platform/foods-backend/internal/platform/realtime"
	"golang.org/x/oauth2"
)

// Explicitly opt-in: real Firebase transport, an isolated localhost PostgreSQL,
// and two real application sessions. The queue is drained locally with the
// production dispatcher/projector; no tasks target the deployed business API.
func TestOrderModalTwoUsersWithRealFirestore(t *testing.T) {
	if os.Getenv("FUDIA_CROSS_DEVICE_FIRESTORE") != "1" {
		t.Skip("explicit real-Firestore browser test required")
	}
	project, identity, key, token := os.Getenv("FUDIA_TEST_FIREBASE_PROJECT"), os.Getenv("FUDIA_TEST_FIREBASE_IDENTITY"), os.Getenv("FUDIA_TEST_FIREBASE_KEY"), os.Getenv("FUDIA_TEST_GOOGLE_TOKEN")
	if project == "" || identity == "" || key == "" || token == "" {
		t.Fatal("real Firebase test configuration is incomplete")
	}
	db, platform := liveFixture(t)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()
	for _, name := range []string{"FUDIA_CONCIERGE_URL", "FUDIA_CONCIERGE_API_KEY", "CONCIERGE_CLOUD_TASKS_QUEUE"} {
		t.Setenv(name, "")
	}
	t.Setenv("MAILING_ENABLED", "false")
	firebase := &livestate.Firebase{HTTP: oauth2.NewClient(ctx, oauth2.StaticTokenSource(&oauth2.Token{AccessToken: token})), Project: project, Identity: identity, APIKey: key}
	transport := firebase.HTTP.Transport
	firebase.HTTP.Transport = liveHTTP(func(r *http.Request) (*http.Response, error) {
		response, err := transport.RoundTrip(r)
		if err == nil && response.StatusCode >= 400 {
			t.Logf("Firebase dependency %s%s: %d", r.URL.Host, r.URL.Path, response.StatusCode)
		}
		return response, err
	})
	// Fail before launching browsers if the test principal cannot perform the
	// same IAM signature used by the deployed API's Firebase bootstrap.
	preflight, _ := http.NewRequestWithContext(ctx, "POST", "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/"+identity+":signBlob", strings.NewReader(`{"payload":"dGVzdC1jcm9zcy1kZXZpY2U="}`))
	preflight.Header.Set("Content-Type", "application/json")
	preflightResponse, err := firebase.HTTP.Do(preflight)
	if err != nil {
		t.Fatal("Firebase signing preflight unavailable")
	}
	preflightResponse.Body.Close()
	if preflightResponse.StatusCode != 200 {
		t.Fatalf("test principal cannot sign Firebase session tokens: HTTP %d; iam.serviceAccounts.signBlob required", preflightResponse.StatusCode)
	}
	live := &liveData{registry: &livestate.Registry{DB: db}, firebase: firebase}
	live.projector = &livestate.Projector{Registry: live.registry, Firebase: firebase}
	api, _, _, _ := newAPI(db, db, nil, realtime.Events{Bootstrap: live.bootstrap, Projector: live.projector}, nil)
	mux := api.Routes()
	live.projector.Handler = mux
	live.projector.Continue = live.projector.PublishPage
	dispatcher := &asyncsignals.Dispatcher{DB: db, Senders: map[string]asyncsignals.Sender{"firestore": asyncsignals.SenderFunc(live.projector.Publish)}}
	wake := make(chan struct{}, 1)
	queue := func(context.Context) {
		select {
		case wake <- struct{}{}:
		default:
		}
	}
	live.projector.Defer = func(_ context.Context, id string, at time.Time) error {
		time.AfterFunc(time.Until(at), func() {
			_, err := db.Exec(ctx, `INSERT INTO async_signals(channel,scope,payload) VALUES('firestore',$1,jsonb_build_object('initial',$2::text)) ON CONFLICT(channel,scope) DO UPDATE SET revision=nextval('async_signal_revision_seq')`, "initial:"+id, id)
			if err == nil {
				queue(ctx)
			}
		})
		return nil
	}
	workerDone := make(chan struct{})
	workerErrors := make(chan error, 8)
	go func() {
		defer close(workerDone)
		for {
			select {
			case <-ctx.Done():
				return
			case <-wake:
				if err := dispatcher.Dispatch(ctx); err != nil {
					select {
					case workerErrors <- err:
					default:
					}
				}
			}
		}
	}()
	t.Cleanup(func() { cancel(); <-workerDone })
	handler := live.registry.Capture(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mux.ServeHTTP(w, r)
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			queue(r.Context())
		}
	}), queue)
	server := httptest.NewServer(handler)
	defer server.Close()
	request := func(method, path, cookie string, body any) (map[string]any, string) {
		t.Helper()
		data, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		r, _ := http.NewRequestWithContext(ctx, method, server.URL+path, bytes.NewReader(data))
		r.Header.Set("Content-Type", "application/json")
		if cookie != "" {
			r.Header.Set("Cookie", cookie)
		}
		if method != "GET" {
			operation, _ := (credentials.Credentials{}).Token()
			r.Header.Set("Idempotency-Key", operation)
		}
		response, err := server.Client().Do(r)
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		payload, _ := io.ReadAll(response.Body)
		if response.StatusCode < 200 || response.StatusCode >= 300 {
			t.Fatalf("%s %s: %d %s", method, path, response.StatusCode, payload)
		}
		out := map[string]any{}
		if len(payload) > 0 {
			if err := json.Unmarshal(payload, &out); err != nil {
				t.Fatal(err)
			}
		}
		value := ""
		for _, c := range response.Cookies() {
			if c.Name == "foods_session" {
				value = c.Name + "=" + c.Value
			}
		}
		return out, value
	}
	platformToken, _ := (credentials.Credentials{}).Token()
	hash := sha256.Sum256([]byte(platformToken))
	if err := db.QueryRow(ctx, `SELECT COALESCE((SELECT id FROM users WHERE platform_admin),$1::uuid)::text,COALESCE((SELECT organization_id FROM users WHERE platform_admin),$2::uuid)::text,COALESCE((SELECT l.id FROM locations l JOIN users u ON u.organization_id=l.organization_id WHERE u.platform_admin ORDER BY l.created_at LIMIT 1),$3::uuid)::text`, platform.UserID, platform.OrganizationID, platform.LocationID).Scan(&platform.UserID, &platform.OrganizationID, &platform.LocationID); err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(ctx, `UPDATE users SET platform_admin=true WHERE id=$1`, platform.UserID)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(ctx, `INSERT INTO sessions(token_hash,user_id,organization_id,location_id,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')`, hash[:], platform.UserID, platform.OrganizationID, platform.LocationID)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(ctx, `INSERT INTO platform_whatsapp_channels(country_code,phone_number,display_name,active,provider_key,routing_key) VALUES('PE','+51999000111','Isolated browser test',true,'+51999000111','+51999000111') ON CONFLICT(country_code) WHERE superseded_by IS NULL DO UPDATE SET provider_key=EXCLUDED.provider_key,routing_key=EXCLUDED.routing_key,active=true,needs_reconciliation=false`)
	if err != nil {
		t.Fatal(err)
	}
	platformCookie := "foods_session=" + platformToken
	plans, _ := request("GET", "/v1/platform/plans", platformCookie, nil)
	plan := ""
	for _, raw := range plans["items"].([]any) {
		item := raw.(map[string]any)
		if item["active"] == true {
			plan = item["id"].(string)
			break
		}
	}
	if plan == "" {
		t.Fatal("no active plan")
	}
	password, _ := (credentials.Credentials{}).Token()
	var taxID string
	if err := db.QueryRow(ctx, `SELECT '20'||lpad(nextval('async_signal_revision_seq')::text,9,'0')`).Scan(&taxID); err != nil {
		t.Fatal(err)
	}
	adminEmail := "admin-" + taxID + "@cross-device.invalid"
	company, _ := request("POST", "/v1/platform/organizations", platformCookie, map[string]any{
		"legalName": "Prueba de sincronización S.A.C.", "tradeName": "Prueba aislada", "taxId": taxID, "timezone": "America/Lima", "planId": plan, "billingCycle": "monthly", "termsAccepted": true, "country": "PE", "currency": "PEN", "currencyPosition": "before", "taxName": "IGV", "taxRate": "0.18", "taxIncluded": true,
		"locationName": "Local de prueba", "locationCode": "TEST", "address": "Dirección de prueba", "adminName": "Administrador de prueba", "adminEmail": adminEmail, "adminPassword": password,
	})
	organizationID, locationID := company["organizationId"].(string), company["locationId"].(string)
	_, adminCookie := request("POST", "/v1/auth/login", "", map[string]string{"email": adminEmail, "password": password})
	request("PATCH", "/v1/admin/restaurant-setup", adminCookie, map[string]string{"serviceMode": "mixed"})
	categories, _ := request("GET", "/v1/admin/categories", adminCookie, nil)
	categoryID := categories["items"].([]any)[0].(map[string]any)["id"]
	products := []map[string]any{}
	for i, name := range []string{"Plato inicial de prueba", "Producto nuevo de prueba"} {
		product, _ := request("POST", "/v1/admin/products", adminCookie, map[string]any{"name": name, "price": []string{"40.00", "8.00"}[i], "categoryId": categoryID, "active": true, "productType": "prepared", "serviceDestination": "kitchen"})
		products = append(products, product)
	}
	zones, _ := request("GET", "/v1/admin/zones?status=active&page=1&pageSize=100", adminCookie, nil)
	zone := zones["items"].([]any)[0].(map[string]any)["name"]
	table, _ := request("POST", "/v1/admin/tables", adminCookie, map[string]any{"name": "Prueba en vivo", "seats": 2, "zone": zone, "active": true})
	request("POST", "/v1/admin/restaurant-setup/complete", adminCookie, nil)
	userCookie := func(role, name string) string {
		t.Helper()
		secret, _ := (credentials.Credentials{}).Token()
		passwordHash, _ := (credentials.Credentials{}).Hash(secret)
		var id string
		email := role + "-" + taxID + "@cross-device.invalid"
		err := db.QueryRow(ctx, `INSERT INTO users(organization_id,email,full_name,password_hash) VALUES($1,$2,$3,$4) RETURNING id::text`, organizationID, email, name, passwordHash).Scan(&id)
		if err != nil {
			t.Fatal(err)
		}
		result, err := db.Exec(ctx, `INSERT INTO user_roles(user_id,role_id,location_id) SELECT $1,id,$2 FROM roles WHERE organization_id=$3 AND system_key=$4`, id, locationID, organizationID, role)
		if err != nil || result.RowsAffected() != 1 {
			t.Fatalf("assign %s: %v", role, err)
		}
		_, cookie := request("POST", "/v1/auth/login", "", map[string]string{"email": email, "password": secret})
		return cookie
	}
	waiterCookie, cashierCookie := userCookie("waiter", "Mozo de prueba"), userCookie("cashier", "Cajero de prueba")
	order, _ := request("POST", "/v1/admin/orders", waiterCookie, map[string]any{"channel": "salon", "tableId": table["id"], "sendToKitchen": true, "items": []any{map[string]any{"productId": products[0]["id"], "qty": 1, "note": "", "selections": []any{}, "modifiers": []any{}}}})

	// Cleanup touches only UIDs registered in this isolated database/company.
	t.Cleanup(func() {
		cleanupCtx, cleanupCancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cleanupCancel()
		rows, err := db.Query(cleanupCtx, `SELECT uid,id::text FROM live_read_models WHERE organization_id=$1`, organizationID)
		if err != nil {
			t.Error(err)
			return
		}
		writes, uids := []any{}, map[string]bool{}
		for rows.Next() {
			var uid, id string
			if err := rows.Scan(&uid, &id); err != nil {
				t.Error(err)
				continue
			}
			uids[uid] = true
			writes = append(writes, map[string]string{"delete": "projects/" + project + "/databases/(default)/documents/liveUsers/" + uid + "/queries/" + id})
		}
		rows.Close()
		for uid := range uids {
			writes = append(writes, map[string]string{"delete": "projects/" + project + "/databases/(default)/documents/liveAccess/" + uid})
		}
		if len(writes) > 0 {
			payload, _ := json.Marshal(map[string]any{"writes": writes})
			req, _ := http.NewRequestWithContext(cleanupCtx, "POST", "https://firestore.googleapis.com/v1/projects/"+project+"/databases/(default)/documents:commit", bytes.NewReader(payload))
			req.Header.Set("Content-Type", "application/json")
			res, err := firebase.HTTP.Do(req)
			if err != nil {
				t.Error(err)
			} else {
				res.Body.Close()
				if res.StatusCode != 200 {
					t.Errorf("clean test projections: %d", res.StatusCode)
				}
			}
		}
	})
	seed, _ := json.Marshal(map[string]any{"apiUrl": server.URL, "cashierCookie": cashierCookie, "waiterCookie": waiterCookie, "orderId": order["id"], "newProduct": "Producto nuevo de prueba"})
	webRoot, _ := filepath.Abs(filepath.Join("..", "..", "..", "foods-admin-web"))
	command := exec.CommandContext(ctx, "node", "tests/helpers/order-two-users-firestore-browser.mjs")
	command.Dir = webRoot
	command.Env = []string{}
	for _, env := range os.Environ() {
		if !strings.HasPrefix(env, "FUDIA_TEST_GOOGLE_TOKEN=") {
			command.Env = append(command.Env, env)
		}
	}
	command.Env = append(command.Env, "FUDIA_CROSS_DEVICE_SEED="+string(seed))
	var output bytes.Buffer
	command.Stdout, command.Stderr = &output, &output
	if err := command.Run(); err != nil {
		t.Errorf("two-user browser: %v\n%s", err, output.String())
	} else {
		t.Log(output.String())
	}
	select {
	case err := <-workerErrors:
		t.Errorf("projection worker: %v", err)
	default:
	}
	// Stop background publication before removing the isolated projections.
	cancel()
	<-workerDone
}
