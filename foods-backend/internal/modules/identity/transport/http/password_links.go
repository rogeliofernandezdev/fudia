package http

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/foods-platform/foods-backend/internal/modules/identity/application"
	shared "github.com/foods-platform/foods-backend/internal/platform/httpapi"
)

func (h *Handler) WithPasswordLinks(links *application.PasswordLinks) *Handler {
	h.passwordLinks = links
	return h
}

func (h *Handler) RequestPasswordLink(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if h.passwordLinks == nil {
		shared.Fail(w, 503, "password_request_unavailable", "No pudimos procesar la solicitud. Intenta nuevamente.")
		return
	}
	if !shared.AllowRequest(w, r, h.limits, "auth.password.request.ip:"+h.address.Resolve(r), 10) {
		return
	}
	var in struct{ Email string }
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 2048)).Decode(&in) != nil || len(in.Email) > 254 {
		shared.Fail(w, 400, "invalid_email", "Ingresa un correo electrónico válido.")
		return
	}
	digest := sha256.Sum256([]byte(strings.ToLower(strings.TrimSpace(in.Email))))
	if !shared.AllowRequest(w, r, h.limits, "auth.password.request.email:"+hex.EncodeToString(digest[:]), 3) {
		return
	}
	if err := h.passwordLinks.Request(r.Context(), in.Email); err != nil {
		shared.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusAccepted)
}

func (h *Handler) ConfirmPasswordLink(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if h.passwordLinks == nil {
		shared.Fail(w, 503, "password_change_unavailable", "No pudimos guardar tu contraseña. Intenta nuevamente.")
		return
	}
	if !shared.AllowRequest(w, r, h.limits, "auth.password.confirm.ip:"+h.address.Resolve(r), 15) {
		return
	}
	var in struct{ Token, Password string }
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 2048)).Decode(&in) != nil {
		shared.Fail(w, 400, "invalid_request", "Revisa los datos enviados.")
		return
	}
	if err := h.passwordLinks.Confirm(r.Context(), in.Token, in.Password); err != nil {
		shared.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
