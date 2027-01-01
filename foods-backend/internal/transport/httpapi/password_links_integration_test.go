package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"
	"time"

	mailingapp "github.com/foods-platform/foods-backend/internal/modules/mailing/application"
	mailingpg "github.com/foods-platform/foods-backend/internal/modules/mailing/infrastructure/postgres"
	"github.com/foods-platform/foods-backend/internal/modules/mailing/providers/sender"
	"github.com/foods-platform/foods-backend/internal/platform/secretbox"
)

func TestAccountPasswordLinks(t *testing.T) {
	fixture, actor, role := seedUserCapacity(t, nil)
	pool := fixture.db
	ctx := context.Background()
	// Leave mail from other integration fixtures pending while this test dispatches its own messages.
	otherMail, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer otherMail.Rollback(ctx)
	if _, err := otherMail.Exec(ctx, `SELECT id FROM mailing_messages WHERE status='pending' FOR UPDATE`); err != nil {
		t.Fatal(err)
	}
	delivery := make(chan string, 5)
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var payload struct {
			HTMLContent string
			TextContent string
		}
		if json.NewDecoder(r.Body).Decode(&payload) != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		if payload.HTMLContent != "" {
			delivery <- payload.HTMLContent
		} else {
			delivery <- payload.TextContent
		}
		w.WriteHeader(http.StatusCreated)
	}))
	defer provider.Close()
	keyring, err := secretbox.New(1, map[int][]byte{1: bytes.Repeat([]byte{7}, 32)})
	if err != nil {
		t.Fatal(err)
	}
	enabled := false
	mailing := mailingapp.NewService(mailingpg.NewSettings(pool), mailingpg.NewMessages(pool),
		&sender.HTTP{Endpoint: provider.URL, APIKey: "fake", From: "fudia@example.test"},
		func() bool { return enabled }, func() string { return "https://fudia.example.test" }, nil).WithPasswordLinks(keyring)
	api := newIntegrationAPI(pool, mailing)
	router := api.Routes()
	post := func(path string, body any, status int, code string) *httptest.ResponseRecorder {
		t.Helper()
		raw, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, httptest.NewRequest("POST", path, bytes.NewReader(raw)))
		if rec.Code != status || !strings.Contains(rec.Body.String(), code) {
			t.Fatalf("%s status=%d body=%s", path, rec.Code, rec.Body.String())
		}
		return rec
	}
	latestToken := func(email, kind string) string {
		t.Helper()
		var encryptedBody string
		if err := pool.QueryRow(ctx, `
			SELECT body FROM mailing_messages WHERE recipient=$1 AND type=$2 AND status='pending'
			ORDER BY created_at DESC LIMIT 1
		`, email, kind).Scan(&encryptedBody); err != nil || !strings.HasPrefix(encryptedBody, "fudia:password-link:") {
			t.Fatalf("missing protected outbox message for %s: %v", kind, err)
		}
		if err := mailing.Dispatch(ctx); err != nil {
			t.Fatal(err)
		}
		select {
		case message := <-delivery:
			if kind == "signup" && !strings.Contains(message, ">Crear mi contraseña</a>") {
				t.Fatal("Brevo should receive the activation button in HTML")
			}
			result := regexp.MustCompile(`https://fudia\.example\.test/establecer-contrasena#token=([A-Za-z0-9_-]{43})`).FindStringSubmatch(message)
			if len(result) != 2 || strings.Contains(encryptedBody, result[1]) {
				t.Fatal("provider must receive a link kept private in the outbox")
			}
			return result[1]
		default:
			t.Fatal("provider did not receive the message")
			return ""
		}
	}
	nonce := time.Now().UnixNano()
	email := fmt.Sprintf("staff-link-%d@example.test", nonce)
	input := fmt.Sprintf(`{"fullName":"Invitada","access":{"email":%q,"sendActivationEmail":true,"assignments":[{"roleId":%q,"locationId":%q}]}}`, email, role, actor.LocationID)
	createStaff := func(status int, code string) {
		t.Helper()
		req := httptest.NewRequest("POST", "/v1/admin/staff", strings.NewReader(input))
		req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, actor))
		rec := httptest.NewRecorder()
		api.createStaff(rec, req)
		if rec.Code != status || !strings.Contains(rec.Body.String(), code) {
			t.Fatalf("staff status=%d body=%s", rec.Code, rec.Body.String())
		}
	}
	createStaff(http.StatusServiceUnavailable, "activation_email_unavailable")
	enabled = true
	createStaff(http.StatusCreated, "") // succeeds with the same email after the rollback
	initialPassword := "FirstPassword123"
	login := func(email, password string, status int) *httptest.ResponseRecorder {
		return post("/v1/auth/login", map[string]string{"email": email, "password": password}, status, "")
	}
	confirm := func(token, password, code string, status int) {
		post("/v1/auth/password-links/confirm", map[string]string{"token": token, "password": password}, status, code)
	}
	login(email, initialPassword, 401)
	token := latestToken(email, "signup")
	confirm(token, "short", "invalid_password", 400)
	confirm(token, initialPassword, "", 204)
	confirm(token, initialPassword, "invalid_password_link", 400)
	session := login(email, initialPassword, 200).Result().Cookies()[0]

	request := func(email string) {
		post("/v1/auth/password-links", map[string]string{"email": email}, 202, "")
	}
	request("unknown@example.test")
	request(email)
	token = latestToken(email, "password_recovery")
	confirm(token, "SecondPassword123", "", 204)
	req := httptest.NewRequest("GET", "/v1/admin/context", nil)
	req.AddCookie(session)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("old session still active: %d", rec.Code)
	}
	login(email, initialPassword, 401)
	login(email, "SecondPassword123", 200)
	request(email)
	token = latestToken(email, "password_recovery")
	if _, err := pool.Exec(ctx, `UPDATE account_password_links SET expires_at=now()-interval '1 minute'
		WHERE user_id=(SELECT id FROM users WHERE email=$1)`, email); err != nil {
		t.Fatal(err)
	}
	confirm(token, "ThirdPassword123", "invalid_password_link", 400)

	seedOperationalWhatsAppChannel(t, pool, "PE", fmt.Sprint(nonce))
	owner := fmt.Sprintf("owner-link-%d@example.test", nonce)
	body := seededOnboardingBody(t, pool, "emprende", fmt.Sprintf("%011d", nonce%100000000000), owner)
	body = bytes.Replace(body, []byte(`"adminPassword":"OwnerPass123"`), []byte(`"sendActivationEmail":true`), 1)
	req = httptest.NewRequest("POST", "/v1/platform/organizations", bytes.NewReader(body))
	req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, actor))
	rec = httptest.NewRecorder()
	api.onboardTenant(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("onboarding status=%d body=%s", rec.Code, rec.Body.String())
	}
	token = latestToken(owner, "signup")
	confirm(token, "OwnerPassword123", "", 204)
	login(owner, "OwnerPassword123", 200)
}
