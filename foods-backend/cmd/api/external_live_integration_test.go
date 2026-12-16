package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	platformdomain "github.com/foods-platform/foods-backend/internal/modules/platformadmin/domain"
	platformpg "github.com/foods-platform/foods-backend/internal/modules/platformadmin/infrastructure/postgres"
	"github.com/foods-platform/foods-backend/internal/platform/asyncsignals"
	"github.com/foods-platform/foods-backend/internal/platform/livestate"
	"github.com/foods-platform/foods-backend/internal/platform/realtime"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

func TestPartnerReadModelReauthorizesAndNeverPublishesAnotherCentral(t *testing.T) {
	db, _ := liveFixture(t)
	ctx := context.Background()
	var partner, operator string
	if err := db.QueryRow(ctx, `INSERT INTO delivery_partners(name,priority,whatsapp_phone) VALUES('Central privada',1,'51'||lpad(nextval('async_signal_revision_seq')::text,10,'0')) RETURNING id::text`).Scan(&partner); err != nil {
		t.Fatal(err)
	}
	if err := db.QueryRow(ctx, `INSERT INTO delivery_partner_operators(partner_id,full_name,email,password_hash,must_change_password) VALUES($1,'Operador de prueba',$2,'unused',false) RETURNING id::text`, partner, partner+"@example.invalid").Scan(&operator); err != nil {
		t.Fatal(err)
	}
	token := "partner-live-" + operator
	hash := sha256.Sum256([]byte(token))
	if _, err := db.Exec(ctx, `INSERT INTO delivery_partner_sessions(token_hash,operator_id,expires_at) VALUES($1,$2,now()+interval '1 hour')`, hash[:], operator); err != nil {
		t.Fatal(err)
	}
	registry := &livestate.Registry{DB: db}
	writes := []string{}
	remote := &http.Client{Transport: liveHTTP(func(r *http.Request) (*http.Response, error) {
		if strings.HasSuffix(r.URL.Path, ":batchGet") {
			return jsonHTTP([]any{}), nil
		}
		data, _ := io.ReadAll(r.Body)
		writes = append(writes, string(data))
		return jsonHTTP(map[string]any{}), nil
	})}
	projector := &livestate.Projector{Registry: registry, Firebase: &livestate.Firebase{HTTP: remote, Project: "synthetic"}}
	api, _, _, _ := newAPI(db, db, nil, realtime.Events{Projector: projector}, nil)
	projector.Handler = api.Routes()
	handler := registry.Capture(projector.Handler, nil)
	request := httptest.NewRequest("GET", "/v1/delivery-partner/panel", nil)
	request.AddCookie(&http.Cookie{Name: "fudia_partner_session", Value: token})
	request.Header.Set("X-Fudia-Live", "1")
	out := httptest.NewRecorder()
	handler.ServeHTTP(out, request)
	if out.Code != 200 || out.Header().Get("X-Fudia-Live-Source") == "" {
		t.Fatalf("capture: %d %s", out.Code, out.Body.String())
	}
	var kind, owner string
	var tenant *string
	if err := db.QueryRow(ctx, `SELECT principal_kind,partner_id::text,organization_id::text FROM live_read_models WHERE id::text=$1`, out.Header().Get("X-Fudia-Live-Source")).Scan(&kind, &owner, &tenant); err != nil {
		t.Fatal(err)
	}
	if kind != "partner" || owner != partner || tenant != nil {
		t.Fatal("operator borrowed a tenant scope")
	}
	signal := func(id string) []asyncsignals.Signal {
		return []asyncsignals.Signal{{Payload: json.RawMessage(fmt.Sprintf(`{"partner":%q,"topic":"delivery-partner"}`, id))}}
	}
	if err := projector.Publish(ctx, signal("00000000-0000-4000-8000-000000000000")); err != nil || len(writes) != 0 {
		t.Fatal("another central woke this subscriber", err)
	}
	if _, err := db.Exec(ctx, `UPDATE delivery_partners SET name='Central actualizada' WHERE id=$1`, partner); err != nil {
		t.Fatal(err)
	}
	if err := projector.Publish(ctx, signal(partner)); err != nil {
		t.Fatal(err)
	}
	if len(writes) != 1 || !strings.Contains(writes[0], "Central actualizada") {
		t.Fatal("authorized DTO missing", writes)
	}
	if _, err := db.Exec(ctx, `UPDATE delivery_partner_sessions SET revoked_at=now() WHERE token_hash=$1`, hash[:]); err != nil {
		t.Fatal(err)
	}
	writes = nil
	if err := projector.Publish(ctx, signal(partner)); err != nil {
		t.Fatal(err)
	}
	if len(writes) != 1 || !strings.Contains(writes[0], "liveAccess") || strings.Contains(writes[0], "Central actualizada") {
		t.Fatal("revoked operator received business data", writes)
	}
}

func TestWhatsAppLinkKeepsLatestCallbackAndOwnerWithoutPolling(t *testing.T) {
	db, scope := liveFixture(t)
	_, other := liveFixture(t)
	ctx := context.Background()
	repo := platformpg.New(db)
	var ref string
	if err := db.QueryRow(ctx, `SELECT gen_random_uuid()::text`).Scan(&ref); err != nil {
		t.Fatal(err)
	}
	state := platformdomain.WhatsAppConnection{Provider: "WHATSMEOW", CountryCode: "PE", SessionRef: ref, State: "connected", PhoneNumber: "+51999999999", Revision: 2}
	// A gateway callback can win the race with the initializing HTTP response.
	if err := repo.RecordWhatsAppConnection(ctx, state); err != nil {
		t.Fatal(err)
	}
	older := state
	older.Revision = 1
	older.State = "pairing"
	older.QRCode = "private-test-qr"
	actual, err := repo.OwnWhatsAppLink(ctx, scope.UserID, older)
	if err != nil || actual.Revision != 2 || actual.QRCode != "" {
		t.Fatal("initialization replaced a newer callback", actual, err)
	}
	if _, err := repo.OwnWhatsAppLink(ctx, other.UserID, older); err == nil {
		t.Fatal("another administrator stole a private pairing")
	}
	if _, err := repo.WhatsAppLink(ctx, other.UserID, ref); err == nil {
		t.Fatal("another administrator read a private pairing")
	}
	if err := repo.RecordWhatsAppConnection(ctx, older); err != nil {
		t.Fatal(err)
	}
	actual, err = repo.WhatsAppLink(ctx, scope.UserID, ref)
	if err != nil || actual.Revision != 2 {
		t.Fatal("stale callback won", actual, err)
	}
	registry := &livestate.Registry{DB: db}
	hash := sha256.Sum256([]byte("link-test"))
	model, err := registry.Register(ctx, livestate.Admission{Scope: requestscope.Scope{UserID: scope.UserID}, SessionHash: hash[:]}, "/v1/platform/whatsapp-link-sessions/"+ref, []string{"whatsapp-link"}, []byte(`{}`))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(ctx, `DELETE FROM async_signals WHERE channel='firestore' AND scope=$1`, "whatsapp-link:"+scope.UserID); err != nil {
		t.Fatal(err)
	}
	if _, err := registry.Renew(ctx, model.UID, []string{model.ID}); err != nil {
		t.Fatal(err)
	}
	var signals int
	if err := db.QueryRow(ctx, `SELECT count(*) FROM async_signals WHERE channel='firestore' AND scope=$1`, "whatsapp-link:"+scope.UserID).Scan(&signals); err != nil || signals != 0 {
		t.Fatal("technical renewal rereads pairing data", signals, err)
	}
}
