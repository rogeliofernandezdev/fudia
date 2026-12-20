package http

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"io"
	"net/http"
	"strings"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/application"
	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/asyncsignals"
	shared "github.com/foods-platform/foods-backend/internal/platform/httpapi"
	"google.golang.org/api/idtoken"
)

type Handler struct {
	service       *application.Service
	callbackToken string
	taskTarget    string
	taskIdentity  string
}

func New(service *application.Service, callbackToken, taskTarget, taskIdentity string) *Handler {
	return &Handler{service: service, callbackToken: strings.TrimSpace(callbackToken), taskTarget: taskTarget, taskIdentity: taskIdentity}
}

func decode(w http.ResponseWriter, r *http.Request, body any) bool {
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10))
	decoder.DisallowUnknownFields()
	if decoder.Decode(body) != nil || decoder.Decode(new(any)) != io.EOF {
		shared.Fail(w, http.StatusBadRequest, "invalid_delivery_payload", "Revisa los datos de la integración.")
		return false
	}
	return true
}

func (h *Handler) Workspace(w http.ResponseWriter, r *http.Request) {
	scope, ok := shared.Scope(w, r)
	if !ok {
		return
	}
	view, err := h.service.Workspace(r.Context(), scope, r.URL.Query()["productId"])
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	shared.WriteJSON(w, http.StatusOK, view)
}

func (h *Handler) Connect(w http.ResponseWriter, r *http.Request) {
	scope, ok := shared.Scope(w, r)
	var input struct {
		PairingCode string `json:"pairingCode"`
	}
	if !ok || !decode(w, r, &input) {
		return
	}
	link, err := h.service.Connect(r.Context(), scope, r.PathValue("companyId"), strings.TrimSpace(input.PairingCode))
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	shared.WriteJSON(w, http.StatusOK, link)
}

func (h *Handler) Publish(w http.ResponseWriter, r *http.Request) {
	scope, ok := shared.Scope(w, r)
	var input struct {
		ProductID string `json:"productId"`
		AppPrice  string `json:"appPrice"`
	}
	if !ok || !decode(w, r, &input) {
		return
	}
	out, err := h.service.Publish(r.Context(), scope, r.PathValue("id"), input.ProductID, input.AppPrice)
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	status := http.StatusOK
	if out.Status == domain.Pending {
		status = http.StatusAccepted
	}
	shared.WriteJSON(w, status, out)
}

func (h *Handler) Confirm(w http.ResponseWriter, r *http.Request) {
	if len(h.callbackToken) < 32 {
		shared.Fail(w, http.StatusNotFound, "delivery_integration_disabled", "Integración no disponible.")
		return
	}
	expected := sha256.Sum256([]byte("Bearer " + h.callbackToken))
	received := sha256.Sum256([]byte(r.Header.Get("Authorization")))
	if subtle.ConstantTimeCompare(expected[:], received[:]) != 1 {
		shared.Fail(w, http.StatusUnauthorized, "unauthenticated", "Identidad de integración inválida.")
		return
	}
	var input domain.Confirmation
	if !decode(w, r, &input) {
		return
	}
	if err := h.service.Confirm(r.Context(), input); err != nil {
		shared.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) Process(w http.ResponseWriter, r *http.Request) {
	if h.taskTarget == "" || h.taskIdentity == "" {
		shared.Fail(w, http.StatusNotFound, "delivery_worker_disabled", "Procesamiento no disponible.")
		return
	}
	token, bearer := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !bearer || token == "" {
		shared.Fail(w, http.StatusUnauthorized, "unauthenticated", "Identidad de tarea inválida.")
		return
	}
	claims, err := idtoken.Validate(r.Context(), token, h.taskTarget)
	if err != nil || claims.Claims["email"] != h.taskIdentity || claims.Claims["email_verified"] != true {
		shared.Fail(w, http.StatusUnauthorized, "unauthenticated", "Identidad de tarea inválida.")
		return
	}
	var body struct {
		Signals []asyncsignals.Signal `json:"signals"`
	}
	if !decode(w, r, &body) {
		return
	}
	for _, signal := range body.Signals {
		var payload struct {
			PublicationID string `json:"publicationId"`
		}
		if json.Unmarshal(signal.Payload, &payload) != nil || payload.PublicationID == "" {
			shared.Fail(w, http.StatusBadRequest, "invalid_delivery_signal", "Publicación de catálogo inválida.")
			return
		}
		if err := h.service.Process(r.Context(), payload.PublicationID); err != nil {
			shared.WriteError(w, err)
			return
		}
	}
	w.WriteHeader(http.StatusNoContent)
}
