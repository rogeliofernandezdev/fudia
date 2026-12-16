package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/identity/infrastructure/credentials"
	reportapp "github.com/foods-platform/foods-backend/internal/modules/reporting/application"
	reportpg "github.com/foods-platform/foods-backend/internal/modules/reporting/infrastructure/postgres"
	"github.com/foods-platform/foods-backend/internal/platform/asyncsignals"
	"github.com/foods-platform/foods-backend/internal/platform/livestate"
	"github.com/foods-platform/foods-backend/internal/platform/realtime"
	"golang.org/x/oauth2"
)

// Explicitly opt-in: real Firebase transport and isolated PostgreSQL. Local
// mode drains the production projector in process. The 1212 cloud mode only
// permits the named temporary database/API and uses its real Cloud Tasks.
func TestOrderModalTwoUsersWithRealFirestore(t *testing.T) {
	if os.Getenv("FUDIA_CROSS_DEVICE_FIRESTORE") != "1" {
		t.Skip("explicit real-Firestore browser test required")
	}
	project, identity, key, token := os.Getenv("FUDIA_TEST_FIREBASE_PROJECT"), os.Getenv("FUDIA_TEST_FIREBASE_IDENTITY"), os.Getenv("FUDIA_TEST_FIREBASE_KEY"), os.Getenv("FUDIA_TEST_GOOGLE_TOKEN")
	emulated := os.Getenv("FUDIA_FIREBASE_EMULATOR") == "1"
	cloud := os.Getenv("FUDIA_ACCEPTANCE_CLOUD") == "1212"
	remoteURL := os.Getenv("FUDIA_ACCEPTANCE_API_URL")
	if cloud && (emulated || remoteURL != "https://fudia-acceptance-api-1212-64178523363.us-central1.run.app") {
		t.Fatal("cloud acceptance target rejected")
	}
	if emulated {
		// Fixed demo project and loopback ports: this mode cannot sign with IAM
		// or publish to a cloud project's documents, even with ADC present.
		project, identity, key, token = "demo-fudia-live", "emulator@example.invalid", "emulator-only", "owner"
	}
	if project == "" || identity == "" || key == "" || (!cloud && token == "") {
		t.Fatal("real Firebase test configuration is incomplete")
	}
	db, platform := liveFixture(t)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()
	for _, name := range []string{"FUDIA_CONCIERGE_URL", "FUDIA_CONCIERGE_API_KEY", "CONCIERGE_CLOUD_TASKS_QUEUE"} {
		if !cloud {
			t.Setenv(name, "")
		}
	}
	t.Setenv("MAILING_ENABLED", "false")
	firebase := &livestate.Firebase{HTTP: oauth2.NewClient(ctx, oauth2.StaticTokenSource(&oauth2.Token{AccessToken: token})), Project: project, Identity: identity, APIKey: key}
	if cloud {
		var err error
		firebase, err = livestate.NewFirebase(ctx, project, identity, key)
		if err != nil {
			t.Fatal(err)
		}
	}
	transport := firebase.HTTP.Transport
	var holdProjection atomic.Bool
	var testOrganization string
	if emulated {
		transport = http.DefaultTransport
	}
	firebase.HTTP.Transport = liveHTTP(func(r *http.Request) (*http.Response, error) {
		if holdProjection.Load() && r.URL.Host == "firestore.googleapis.com" && strings.HasSuffix(r.URL.Path, ":commit") {
			body, readErr := io.ReadAll(r.Body)
			if readErr != nil {
				return nil, readErr
			}
			r.Body = io.NopCloser(bytes.NewReader(body))
			if bytes.Contains(body, []byte("/liveUsers/")) {
				return &http.Response{StatusCode: 503, Body: io.NopCloser(strings.NewReader(`{}`))}, nil
			}
		}
		if emulated {
			switch r.URL.Host {
			case "iamcredentials.googleapis.com":
				return jsonHTTP(map[string]string{"signedBlob": "ZW11bGF0b3Itb25seQ=="}), nil
			case "firestore.googleapis.com":
				r = r.Clone(r.Context())
				r.URL.Scheme, r.URL.Host = "http", "127.0.0.1:18080"
				r.Header.Set("Authorization", "Bearer owner")
			default:
				t.Fatalf("unexpected remote dependency in emulator mode: %s", r.URL.Host)
			}
		}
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
	if emulated {
		t.Log("Real Firestore/Auth emulators; IAM signature is synthetic, no cloud certification")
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
				if err := dispatcher.Dispatch(ctx); err != nil && !holdProjection.Load() {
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
		if emulated && strings.HasPrefix(r.URL.Path, "/test/") {
			if r.Method != "POST" || r.Header.Get("X-Fudia-Acceptance") != "loopback" || testOrganization == "" {
				w.WriteHeader(403)
				return
			}
			if r.URL.Path == "/test/hold-projections" {
				holdProjection.Store(true)
				w.WriteHeader(204)
				return
			}
			if r.URL.Path == "/test/repair-projections" {
				// Simulate Tasks already having ACKed a wakeup, followed by an
				// extreme downstream delay. Only this isolated company is touched.
				_, err := db.Exec(r.Context(), `UPDATE live_read_models SET dirty_since=now()-interval '3 minutes' WHERE organization_id=$1 AND dirty_since IS NOT NULL`, testOrganization)
				if err == nil {
					_, err = db.Exec(r.Context(), `DELETE FROM async_signals WHERE channel='firestore' AND (payload->>'organization'=$1 OR payload->>'initial' IN(SELECT id::text FROM live_read_models WHERE organization_id=$1::uuid))`, testOrganization)
				}
				reports := reportapp.NewOperationalReports(reportpg.New(db))
				snapshot, snapErr := (operationalConditions{db: db, reports: reports}).Snapshot(r.Context())
				if err == nil {
					err = snapErr
				}
				if err == nil && snapshot.LiveProjectionOldestAgeSeconds < 179 {
					err = fmt.Errorf("projection lag not detected: %+v", snapshot)
				}
				if err == nil {
					err = live.registry.RequeueStalled(r.Context())
				}
				holdProjection.Store(false)
				if err == nil {
					err = dispatcher.Dispatch(r.Context())
				}
				if err != nil {
					t.Errorf("projection repair: %v", err)
					w.WriteHeader(500)
					return
				}
				_ = json.NewEncoder(w).Encode(map[string]any{"detectedAgeSeconds": snapshot.LiveProjectionOldestAgeSeconds, "requeued": true})
				return
			}
			w.WriteHeader(404)
			return
		}
		mux.ServeHTTP(w, r)
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			queue(r.Context())
		}
	}), queue)
	server := httptest.NewServer(handler)
	defer server.Close()
	apiURL := server.URL
	if cloud {
		apiURL = remoteURL
	}
	request := func(method, path, cookie string, body any) (map[string]any, string) {
		t.Helper()
		data, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		var requestBody io.Reader
		if method != http.MethodGet && method != http.MethodHead {
			requestBody = bytes.NewReader(data)
		}
		r, _ := http.NewRequestWithContext(ctx, method, apiURL+path, requestBody)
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
	if cloud {
		_, err = db.Exec(ctx, `WITH configured AS (
		 UPDATE platform_whatsapp_channels SET provider='FUDIA_WEB',phone_number='',
		 provider_key='acceptance-web-1212',routing_key=gen_random_uuid()::text,
		 active=true,needs_reconciliation=false,revision=revision+1
		 WHERE country_code='PE' AND superseded_by IS NULL RETURNING *
		) INSERT INTO platform_whatsapp_routes(routing_key,country_code,provider,provider_key,phone_number)
		 SELECT routing_key,country_code,provider,provider_key,phone_number FROM configured`)
		if err != nil {
			t.Fatal(err)
		}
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
	testOrganization = organizationID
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
	chatTable := table
	if cloud {
		chatTable, _ = request("POST", "/v1/admin/tables", adminCookie, map[string]any{"name": "Mesa chat de prueba", "seats": 2, "zone": zone, "active": true})
	}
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
	var adminID, shiftID string
	if err := db.QueryRow(ctx, `SELECT id::text FROM users WHERE email=$1`, adminEmail).Scan(&adminID); err != nil {
		t.Fatal(err)
	}
	if err := db.QueryRow(ctx, `WITH r AS (
		INSERT INTO cash_registers(organization_id,location_id,name,created_by)
		VALUES($1,$2,'Caja de aceptación',$3) RETURNING id
	), shift AS (
		INSERT INTO cash_shifts(organization_id,location_id,cash_register_id,opened_by,business_date)
		SELECT $1,$2,id,$3,current_date FROM r RETURNING id
	)
	INSERT INTO cash_shift_users(organization_id,location_id,shift_id,user_id,assigned_by)
	SELECT $1,$2,id,$3,$3 FROM shift RETURNING shift_id::text`, organizationID, locationID, adminID).Scan(&shiftID); err != nil {
		t.Fatal(err)
	}
	paymentOrders := []map[string]string{}
	for n := range 20 {
		var id, code string
		if err := db.QueryRow(ctx, `INSERT INTO orders(organization_id,location_id,channel,status,customer_name,subtotal,total,created_by) VALUES($1,$2,'recojo','listo',$3,40,40,$4) RETURNING id::text,code`, organizationID, locationID, fmt.Sprintf("Cliente de aceptación %02d", n+1), adminID).Scan(&id, &code); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(ctx, `INSERT INTO order_items(organization_id,order_id,product_id,name,qty,unit_price) VALUES($1,$2,$3,'Consumo de prueba',1,40)`, organizationID, id, products[0]["id"]); err != nil {
			t.Fatal(err)
		}
		paymentOrders = append(paymentOrders, map[string]string{"id": id, "code": code})
	}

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
	seed, _ := json.Marshal(map[string]any{"apiUrl": apiURL, "cashierCookie": cashierCookie, "waiterCookie": waiterCookie, "adminCookie": adminCookie, "shiftId": shiftID, "paymentOrders": paymentOrders, "orderId": order["id"], "newProduct": "Producto nuevo de prueba", "chatQr": chatTable["qrToken"]})
	webRoot, _ := filepath.Abs(filepath.Join("..", "..", "..", "foods-admin-web"))
	browserCtx := ctx
	if cloud {
		var end context.CancelFunc
		browserCtx, end = context.WithTimeout(ctx, 165*time.Second)
		defer end()
	}
	command := exec.CommandContext(browserCtx, "node", "tests/helpers/order-two-users-firestore-browser.mjs")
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
	var payments, paidOrders int
	var amount string
	if err := db.QueryRow(ctx, `SELECT count(*),count(DISTINCT order_id),COALESCE(sum(amount),0)::text FROM payments WHERE organization_id=$1`, organizationID).Scan(&payments, &paidOrders, &amount); err != nil {
		t.Fatal(err)
	}
	if payments != 20 || paidOrders != 20 || amount != "800.00" {
		t.Errorf("twenty independent payments, including lost response replay: rows=%d orders=%d amount=%s", payments, paidOrders, amount)
	} else {
		t.Log("SQL proof: twenty payment rows, twenty distinct orders, total 800.00; lost-response retry did not add a row")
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
