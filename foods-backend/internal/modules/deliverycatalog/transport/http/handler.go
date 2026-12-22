package http

import (
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/application"
	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/asyncsignals"
	shared "github.com/foods-platform/foods-backend/internal/platform/httpapi"
	"google.golang.org/api/idtoken"
)

type Handler struct {
	service      *application.Service
	taskTarget   string
	taskIdentity string
}

func New(service *application.Service, taskTarget, taskIdentity string) *Handler {
	return &Handler{service: service, taskTarget: taskTarget, taskIdentity: taskIdentity}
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

func decodeOptional(w http.ResponseWriter, r *http.Request, body any) (bool, bool) {
	if r.Body == nil {
		return false, true
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10))
	decoder.DisallowUnknownFields()
	err := decoder.Decode(body)
	if err == io.EOF {
		return false, true
	}
	if err != nil || decoder.Decode(new(any)) != io.EOF {
		shared.Fail(w, http.StatusBadRequest, "invalid_delivery_payload", "Revisa los datos de la integración.")
		return false, false
	}
	return true, true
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
		Provider    string `json:"provider"`
		PairingCode string `json:"pairingCode"`
		BasePath    string `json:"basePath,omitempty"`
		Token       string `json:"token,omitempty"`
	}
	if !ok || !decode(w, r, &input) {
		return
	}
	link, err := h.service.Connect(r.Context(), scope, r.PathValue("companyId"), strings.TrimSpace(input.Provider), strings.TrimSpace(input.PairingCode), strings.TrimSpace(input.BasePath), input.Token)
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
		AppPrice  string `json:"appPrice,omitempty"`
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

func (h *Handler) Candidates(w http.ResponseWriter, r *http.Request) {
	h.candidatePage(w, r, []string{r.PathValue("id")}, true)
}

func (h *Handler) CandidatePage(w http.ResponseWriter, r *http.Request) {
	h.candidatePage(w, r, r.URL.Query()["connectionId"], false)
}

func (h *Handler) candidatePage(w http.ResponseWriter, r *http.Request, connectionIDs []string, legacy bool) {
	scope, ok := shared.Scope(w, r)
	if !ok {
		return
	}
	query := r.URL.Query()
	page := 1
	if raw := query.Get("page"); raw != "" {
		var err error
		page, err = strconv.Atoi(raw)
		if err != nil {
			shared.Fail(w, http.StatusBadRequest, "invalid_delivery_page", "Selecciona una página válida.")
			return
		}
	}
	status := query.Get("status")
	if status == "" {
		status = "all"
	}
	out, err := h.service.CandidatePage(r.Context(), scope, domain.CandidateFilter{
		ConnectionIDs: connectionIDs, Search: query.Get("q"), CategoryID: query.Get("categoryId"), Status: status, Page: page,
	})
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	if legacy {
		items := make([]domain.PublicationCandidate, 0, len(out.Items))
		for _, product := range out.Items {
			destination := product.Destinations[0]
			items = append(items, domain.PublicationCandidate{
				ProductID: product.ProductID, Name: product.Name, CategoryName: product.CategoryName,
				Price: product.Price, Eligible: destination.Eligible, Reason: destination.Reason, Status: destination.Status,
				PublicationID: destination.PublicationID, AppPrice: destination.AppPrice,
				PendingAppPrice: destination.PendingAppPrice, PriceSyncStatus: destination.PriceSyncStatus,
			})
		}
		shared.WriteJSON(w, http.StatusOK, domain.CandidateList{Items: items, Page: out.Page, HasMore: out.HasMore})
		return
	}
	shared.WriteJSON(w, http.StatusOK, out)
}

func (h *Handler) PublishBatch(w http.ResponseWriter, r *http.Request) {
	scope, ok := shared.Scope(w, r)
	var input struct {
		ProductIDs []string                  `json:"productIds,omitempty"`
		Items      []domain.BatchPublishItem `json:"items,omitempty"`
	}
	if !ok || !decode(w, r, &input) {
		return
	}
	if len(input.Items) > 0 && len(input.ProductIDs) > 0 {
		shared.Fail(w, http.StatusBadRequest, "invalid_delivery_payload", "Envía los platos usando items o productIds, pero no ambos.")
		return
	}
	items := input.Items
	if len(items) == 0 && len(input.ProductIDs) > 0 {
		items = make([]domain.BatchPublishItem, len(input.ProductIDs))
		for i, id := range input.ProductIDs {
			items[i] = domain.BatchPublishItem{ProductID: id}
		}
	}
	out, err := h.service.PublishBatch(r.Context(), scope, r.PathValue("id"), items)
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	status := http.StatusOK
	for _, pub := range out.Publications {
		if pub.Status == domain.Pending {
			status = http.StatusAccepted
			break
		}
	}
	shared.WriteJSON(w, status, out)
}

func (h *Handler) Confirm(w http.ResponseWriter, r *http.Request) {
	provider := r.PathValue("provider")
	var input domain.Confirmation
	if !decode(w, r, &input) {
		return
	}
	if err := h.service.CheckConnectionCallback(r.Context(), provider, input.ConnectionID, r.Header.Get("Authorization")); err != nil {
		shared.WriteError(w, err)
		return
	}
	if err := h.service.Confirm(r.Context(), provider, input); err != nil {
		shared.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) authorizeTask(w http.ResponseWriter, r *http.Request) bool {
	if h.taskTarget == "" || h.taskIdentity == "" {
		shared.Fail(w, http.StatusNotFound, "delivery_worker_disabled", "Procesamiento no disponible.")
		return false
	}
	token, bearer := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !bearer || token == "" {
		shared.Fail(w, http.StatusUnauthorized, "unauthenticated", "Identidad de tarea inválida.")
		return false
	}
	claims, err := idtoken.Validate(r.Context(), token, h.taskTarget)
	if err != nil || claims.Claims["email"] != h.taskIdentity || claims.Claims["email_verified"] != true {
		shared.Fail(w, http.StatusUnauthorized, "unauthenticated", "Identidad de tarea inválida.")
		return false
	}
	return true
}

func (h *Handler) Process(w http.ResponseWriter, r *http.Request) {
	if !h.authorizeTask(w, r) {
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

func (h *Handler) LegacyConfirm(w http.ResponseWriter, r *http.Request) {
	r.SetPathValue("provider", "warigoo")
	h.Confirm(w, r)
}

func (h *Handler) Providers(w http.ResponseWriter, r *http.Request) {
	out, err := h.service.Providers(r.Context())
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	shared.WriteJSON(w, http.StatusOK, out)
}

func (h *Handler) SaveProvider(w http.ResponseWriter, r *http.Request) {
	var input domain.ProviderDraft
	if !decode(w, r, &input) {
		return
	}
	create := r.Method == http.MethodPost
	if !create {
		input.Code = r.PathValue("provider")
	}
	out, err := h.service.SaveProvider(r.Context(), input, create)
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	status := http.StatusOK
	if create {
		status = http.StatusCreated
	}
	shared.WriteJSON(w, status, out)
}

func (h *Handler) FudiaCapabilities(w http.ResponseWriter, r *http.Request) {
	if err := h.service.CheckConnectionCallback(r.Context(), r.PathValue("provider"), r.URL.Query().Get("connectionId"), r.Header.Get("Authorization")); err != nil {
		shared.WriteError(w, err)
		return
	}
	shared.WriteJSON(w, http.StatusOK, map[string]any{"data": domain.Capabilities{
		Version:    domain.ContractVersion,
		Operations: []string{domain.CapabilityPublicationResult, domain.CapabilityOrders, "orders.accept"},
	}})
}

func (h *Handler) AssessProviderDraft(w http.ResponseWriter, r *http.Request) {
	var input domain.ProviderTestInput
	if !decode(w, r, &input) {
		return
	}
	result, err := h.service.AssessProviderDraft(r.Context(), input)
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	shared.WriteJSON(w, http.StatusOK, result)
}

func (h *Handler) AssessProvider(w http.ResponseWriter, r *http.Request) {
	var input domain.ProviderTestInput
	hasBody, ok := decodeOptional(w, r, &input)
	if !ok {
		return
	}
	var draft *domain.ProviderTestInput
	if hasBody {
		draft = &input
	}
	result, err := h.service.AssessProvider(r.Context(), r.PathValue("provider"), draft)
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	shared.WriteJSON(w, http.StatusOK, result)
}

func (h *Handler) AssessConnection(w http.ResponseWriter, r *http.Request) {
	scope, ok := shared.Scope(w, r)
	if !ok {
		return
	}
	var input domain.ConnectionTestInput
	hasBody, ok := decodeOptional(w, r, &input)
	if !ok {
		return
	}
	var draft *domain.ConnectionTestInput
	if hasBody {
		draft = &input
	}
	result, err := h.service.AssessConnection(r.Context(), scope, r.PathValue("id"), draft)
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	shared.WriteJSON(w, http.StatusOK, result)
}

func (h *Handler) SetConnectionSettings(w http.ResponseWriter, r *http.Request) {
	scope, ok := shared.Scope(w, r)
	var input struct {
		Active *bool `json:"active"`
		Stock  *bool `json:"stockEnabled"`
	}
	if !ok || !decode(w, r, &input) {
		return
	}
	if input.Active == nil && input.Stock == nil {
		shared.Fail(w, http.StatusBadRequest, "invalid_delivery_connection", "Indica si quieres activar o pausar la conexión.")
		return
	}
	result, err := h.service.SetConnectionSettings(r.Context(), scope, r.PathValue("id"), input.Active, input.Stock)
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	shared.WriteJSON(w, http.StatusOK, result)
}

func (h *Handler) ProcessStock(w http.ResponseWriter, r *http.Request) {
	if !h.authorizeTask(w, r) {
		return
	}
	var task domain.StockTask
	if !decode(w, r, &task) {
		return
	}
	if err := h.service.ProcessStock(r.Context(), task); err != nil {
		shared.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) StockSummary(w http.ResponseWriter, r *http.Request) {
	scope, ok := shared.Scope(w, r)
	if !ok {
		return
	}
	out, err := h.service.StockSummary(r.Context(), scope, r.PathValue("id"))
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	shared.WriteJSON(w, http.StatusOK, out)
}

func (h *Handler) OrderCredential(w http.ResponseWriter, r *http.Request) {
	scope, ok := shared.Scope(w, r)
	var input struct {
		Token string `json:"token"`
	}
	if !ok || !decode(w, r, &input) {
		return
	}
	if err := h.service.SetOrderCredential(r.Context(), scope, r.PathValue("id"), input.Token); err != nil {
		shared.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
func (h *Handler) ReceiveOrder(w http.ResponseWriter, r *http.Request) {
	var input domain.ExternalOrderInput
	if !decode(w, r, &input) {
		return
	}
	out, created, err := h.service.ReceiveOrder(r.Context(), r.PathValue("provider"), r.Header.Get("Authorization"), input)
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	status := http.StatusOK
	if created {
		status = http.StatusCreated
	}
	shared.WriteJSON(w, status, out)
}
func (h *Handler) ReadOrder(w http.ResponseWriter, r *http.Request) {
	out, err := h.service.ReadOrder(r.Context(), r.PathValue("provider"), r.Header.Get("Authorization"),
		r.URL.Query().Get("connectionId"), r.PathValue("externalId"))
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	shared.WriteJSON(w, http.StatusOK, out)
}
func (h *Handler) CancelOrder(w http.ResponseWriter, r *http.Request) {
	var input struct {
		ConnectionID string `json:"connectionId"`
		Reason       string `json:"reason"`
	}
	if !decode(w, r, &input) {
		return
	}
	err := h.service.CancelOrder(r.Context(), r.PathValue("provider"), r.Header.Get("Authorization"), r.PathValue("externalId"), input.ConnectionID, input.Reason)
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
func (h *Handler) ListOrders(w http.ResponseWriter, r *http.Request) {
	scope, ok := shared.Scope(w, r)
	if !ok {
		return
	}
	out, err := h.service.ListOrders(r.Context(), scope)
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	shared.WriteJSON(w, http.StatusOK, map[string]any{"items": out})
}
func (h *Handler) DecideOrder(w http.ResponseWriter, r *http.Request) {
	scope, ok := shared.Scope(w, r)
	var in struct {
		Decision string `json:"decision"`
		Reason   string `json:"reason"`
	}
	if !ok || !decode(w, r, &in) {
		return
	}
	out, err := h.service.DecideOrder(r.Context(), scope, r.PathValue("id"), in.Decision, in.Reason)
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	shared.WriteJSON(w, http.StatusOK, out)
}

func (h *Handler) CheckVendor(w http.ResponseWriter, r *http.Request) {
	var in domain.VendorCredentials
	if !decode(w, r, &in) {
		return
	}
	out, err := h.service.CheckVendor(r.Context(), r.PathValue("adapter"), in)
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	shared.WriteJSON(w, http.StatusOK, out)
}

func (h *Handler) RetryStock(w http.ResponseWriter, r *http.Request) {
	scope, ok := shared.Scope(w, r)
	if !ok {
		return
	}
	if err := h.service.RetryStock(r.Context(), scope, r.PathValue("id")); err != nil {
		shared.WriteError(w, err)
		return
	}
	shared.WriteJSON(w, http.StatusAccepted, map[string]bool{"queued": true})
}

func (h *Handler) OutboundCredential(w http.ResponseWriter, r *http.Request) {
	scope, ok := shared.Scope(w, r)
	var in domain.OutboundCredentialInput
	if !ok || !decode(w, r, &in) {
		return
	}
	if err := h.service.SetOutboundCredential(r.Context(), scope, r.PathValue("id"), in); err != nil {
		shared.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) Settlements(w http.ResponseWriter, r *http.Request) {
	scope, ok := shared.Scope(w, r)
	if !ok {
		return
	}
	page, size := 1, 20
	if n, err := strconv.Atoi(r.URL.Query().Get("page")); err == nil {
		page = n
	}
	if n, err := strconv.Atoi(r.URL.Query().Get("pageSize")); err == nil {
		size = n
	}
	out, err := h.service.Settlements(r.Context(), scope, r.PathValue("id"), page, size)
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	shared.WriteJSON(w, http.StatusOK, out)
}
func (h *Handler) ConfirmSettlement(w http.ResponseWriter, r *http.Request) {
	scope, ok := shared.Scope(w, r)
	var in domain.SettlementConfirmation
	if !ok || !decode(w, r, &in) {
		return
	}
	out, err := h.service.ConfirmSettlement(r.Context(), scope, r.PathValue("id"), r.PathValue("receiptId"), in)
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	shared.WriteJSON(w, http.StatusOK, out)
}

func (h *Handler) ProcessOrderProgress(w http.ResponseWriter, r *http.Request) {
	if !h.authorizeTask(w, r) {
		return
	}
	var task domain.OrderProgressTask
	if !decode(w, r, &task) {
		return
	}
	if err := h.service.ProcessOrderProgress(r.Context(), task); err != nil {
		shared.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) UpdatePrice(w http.ResponseWriter, r *http.Request) {
	scope, ok := shared.Scope(w, r)
	var in struct {
		AppPrice string `json:"appPrice"`
	}
	if !ok || !decode(w, r, &in) {
		return
	}
	if err := h.service.UpdatePrice(r.Context(), scope, r.PathValue("id"), r.PathValue("publicationId"), in.AppPrice); err != nil {
		shared.WriteError(w, err)
		return
	}
	shared.WriteJSON(w, http.StatusAccepted, map[string]bool{"queued": true})
}

func (h *Handler) UpdatePricesBatch(w http.ResponseWriter, r *http.Request) {
	scope, ok := shared.Scope(w, r)
	var in struct {
		Items []domain.BatchPriceItem `json:"items"`
	}
	if !ok || !decode(w, r, &in) {
		return
	}
	out, err := h.service.UpdatePricesBatch(r.Context(), scope, r.PathValue("id"), in.Items)
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	status := http.StatusOK
	for _, pub := range out.Updated {
		if pub.PriceSyncStatus == "pending" || pub.PriceSyncStatus == "retrying" {
			status = http.StatusAccepted
			break
		}
	}
	shared.WriteJSON(w, status, out)
}
func (h *Handler) ProcessPrice(w http.ResponseWriter, r *http.Request) {
	if !h.authorizeTask(w, r) {
		return
	}
	var task domain.PriceTask
	if !decode(w, r, &task) {
		return
	}
	if err := h.service.ProcessPrice(r.Context(), task); err != nil {
		shared.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) AcceptOrder(w http.ResponseWriter, r *http.Request) {
	var input struct {
		ConnectionID string `json:"connectionId"`
	}
	if !decode(w, r, &input) {
		return
	}
	out, err := h.service.AcceptOrder(r.Context(), r.PathValue("provider"), r.Header.Get("Authorization"), r.PathValue("externalId"), input.ConnectionID)
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	shared.WriteJSON(w, http.StatusOK, out)
}
