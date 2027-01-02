// Package mailing enqueues, dispatches and administers platform emails.
package application

import (
	"context"
	"errors"
	"log/slog"
	"math/rand"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/foods-platform/foods-backend/internal/modules/mailing/contracts"
	"github.com/foods-platform/foods-backend/internal/modules/mailing/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/observability"
	"github.com/foods-platform/foods-backend/internal/platform/secretbox"
)

// ErrLeaseLost means another dispatcher owns the message now: the processing
// token of this claim no longer matches, so its result must not be written.
var ErrLeaseLost = errors.New("mailing lease lost")

// SettingsRepository stores the per-type switch; the catalog stays in domain.
type SettingsRepository interface {
	Active(ctx context.Context, kind string) (bool, error)
	SetActive(ctx context.Context, kind string, active bool) (bool, error)
	All(ctx context.Context) (map[string]bool, error)
}

// MessagesRepository is the durable outbox; enqueue never performs network I/O.
// Enqueue and the settings lookup join the caller's transaction when its
// context carries one, so a business write and its email commit together.
type MessagesRepository interface {
	Enqueue(ctx context.Context, kind, recipient, subject, body string) error
	// Claim leases due messages: it consumes one attempt, issues a fresh
	// processing token and first moves exhausted, unleased messages to dead.
	Claim(ctx context.Context, limit int, lease time.Duration, maxAttempts int) ([]domain.ClaimedMessage, error)
	// MarkDelivered, MarkFailed and Release require the claim token and return
	// ErrLeaseLost when another dispatcher reclaimed the message.
	MarkDelivered(ctx context.Context, id, token string) error
	MarkFailed(ctx context.Context, id, token string, retryAt time.Time, lastError string, dead bool) error
	Release(ctx context.Context, id, token string) error
	List(ctx context.Context, filter MessageFilter) (MessagePage, error)
}

// Transport sends one rendered message. Available false means no transport is
// configured and the service skips instead of queueing unreachable mail.
type Transport interface {
	Send(ctx context.Context, recipient, subject, body string) error
	Describe() string
	Available() bool
}

type htmlTransport interface {
	SendHTML(ctx context.Context, recipient, subject, text, html string) error
}

func sendContent(ctx context.Context, transport Transport, recipient, subject string, content domain.Content) error {
	if sender, ok := transport.(htmlTransport); ok && content.HTML != "" {
		return sender.SendHTML(ctx, recipient, subject, content.Body, content.HTML)
	}
	return transport.Send(ctx, recipient, subject, content.Body)
}

const (
	defaultDispatchLimit = 20
	defaultMaxAttempts   = 5
	defaultLease         = 2 * time.Minute
	backoffBase          = time.Minute
	backoffCap           = 30 * time.Minute
)

type Service struct {
	settings  SettingsRepository
	messages  MessagesRepository
	transport Transport
	// master is the environment kill-switch; it overrides every DB switch.
	master   func() bool
	appLink  func() string
	linkKeys *secretbox.Keyring
	// opsRecipients resolves the operational staff addresses from configuration.
	opsRecipients func() []string
	now           func() time.Time
	backoff       func(attempts int) time.Duration
	maxClaims     int
}

func NewService(settings SettingsRepository, messages MessagesRepository, transport Transport, master func() bool, appLink func() string, opsRecipients func() []string) *Service {
	return &Service{
		settings: settings, messages: messages, transport: transport,
		master: master, appLink: appLink, opsRecipients: opsRecipients,
		now:       time.Now,
		backoff:   exponentialBackoff,
		maxClaims: defaultDispatchLimit,
	}
}

func exponentialBackoff(attempts int) time.Duration {
	if attempts < 1 {
		return backoffBase
	}
	delay := backoffBase
	for range attempts - 1 {
		delay *= 2
		if delay >= backoffCap {
			return backoffCap + jitter()
		}
	}
	if delay > backoffCap {
		delay = backoffCap
	}
	return delay + jitter()
}

func jitter() time.Duration { return time.Duration(rand.Int63n(int64(15 * time.Second))) }

func mailingFailure(kind apperror.Kind, code, message string) error {
	return apperror.New(kind, code, message)
}

// SendInput is the internal send request; data keys belong to the template.
type SendInput struct {
	Kind      string
	Recipient string
	Data      map[string]string
}

// Send validates, respects the switches and enqueues. Skips (kill-switch,
// switched-off type, no transport, no recipients) are logged and reported as
// success: the caller's use case must never depend on email delivery.
func (s *Service) Send(ctx context.Context, in SendInput) error {
	if !domain.ValidType(in.Kind) {
		return mailingFailure(apperror.Invalid, "invalid_mailing_type", "Ese tipo de correo no existe.")
	}
	if !domain.ValidRecipient(in.Recipient) {
		return mailingFailure(apperror.Invalid, "invalid_mailing_recipient", "El correo del destinatario no es válido.")
	}
	if !s.master() || s.transport == nil || !s.transport.Available() {
		slog.InfoContext(ctx, "mailing_skipped_disabled", "type", in.Kind)
		return nil
	}
	active, err := s.settings.Active(ctx, in.Kind)
	if err != nil {
		return mailingFailure(apperror.Unavailable, "mailing_unavailable", "No pudimos validar el estado del tipo de correo.")
	}
	if !active {
		slog.InfoContext(ctx, "mailing_skipped_switch_off", "type", in.Kind)
		return nil
	}
	if in.Kind == domain.TypeSignup && s.appLink != nil && in.Data != nil {
		if link := strings.TrimSpace(s.appLink()); link != "" {
			in.Data["appLink"] = link
		}
	}
	content, err := domain.Render(in.Kind, in.Data)
	if err != nil {
		return mailingFailure(apperror.Invalid, "invalid_mailing_type", "Ese tipo de correo no existe.")
	}
	recipient := strings.ToLower(strings.TrimSpace(in.Recipient))
	if err = s.messages.Enqueue(ctx, in.Kind, recipient, content.Subject, content.Body); err != nil {
		return mailingFailure(apperror.Unavailable, "mailing_unavailable", "No pudimos registrar el correo para su envío.")
	}
	slog.InfoContext(ctx, "mailing_enqueued", "type", in.Kind)
	return nil
}

// SendSignup implements the published contract for registration welcome mail.
func (s *Service) SendSignup(ctx context.Context, in contracts.SignupWelcome) error {
	return s.Send(ctx, SendInput{
		Kind:      domain.TypeSignup,
		Recipient: in.Email,
		Data:      map[string]string{"name": in.Name, "organization": in.Organization},
	})
}

// AlertsConfigured reports whether operational alerts can reach someone and,
// when not, a stable reason for logs: kill-switch, transport or recipients.
func (s *Service) AlertsConfigured() (bool, string) {
	switch {
	case s.master == nil || !s.master():
		return false, "mailing_disabled"
	case s.transport == nil || !s.transport.Available():
		return false, "transport_unavailable"
	case s.opsRecipients == nil || len(s.opsRecipients()) == 0:
		return false, "no_recipients"
	}
	return true, ""
}

// SendOpsAlert implements the published contract for operational alerts. The
// recipients come from configuration, never from the caller.
func (s *Service) SendOpsAlert(ctx context.Context, in contracts.OpsAlert) error {
	recipients := s.opsRecipients()
	if len(recipients) == 0 {
		slog.WarnContext(ctx, "mailing_ops_alert_without_recipients", "condition", in.Condition)
		return nil
	}
	detected := ""
	if s.now != nil {
		detected = s.now().UTC().Format(time.RFC3339)
	}
	state := ""
	if in.Resolved {
		state = "resolved"
	}
	for _, recipient := range recipients {
		if err := s.Send(ctx, SendInput{
			Kind:      domain.TypeOpsAlert,
			Recipient: recipient,
			Data:      map[string]string{"condition": in.Condition, "detail": in.Detail, "detectedAt": detected, "state": state},
		}); err != nil {
			return err
		}
	}
	return nil
}

// Dispatch claims due messages and delivers them one by one. The claim already
// consumed an attempt, so a dispatcher that dies mid-send cannot retry a
// message forever: once the budget is spent the next claim marks it dead.
// Results are written only with the claim token (fencing). Messages still
// unsent when half the lease has elapsed are released, so another pass sends
// them without spending an attempt and without racing a reclaim.
func (s *Service) Dispatch(ctx context.Context) error {
	if s.transport == nil || !s.transport.Available() {
		return nil
	}
	claimedAt := s.now()
	batch, err := s.messages.Claim(ctx, s.maxClaims, defaultLease, defaultMaxAttempts)
	if err != nil {
		return err
	}
	for index, message := range batch {
		if s.now().Sub(claimedAt) > defaultLease/2 {
			for _, pending := range batch[index:] {
				if releaseErr := s.messages.Release(ctx, pending.ID, pending.Token); releaseErr != nil && !errors.Is(releaseErr, ErrLeaseLost) {
					return releaseErr
				}
			}
			slog.WarnContext(ctx, "mailing_dispatch_released", "count", len(batch)-index)
			return nil
		}
		content := domain.Content{Body: message.Body}
		protected := strings.HasPrefix(message.Body, protectedBodyPrefix)
		var sendErr error
		var expiredOrInvalid bool
		var recipientRejected bool
		if protected {
			content, expiredOrInvalid, sendErr = s.openPasswordLink(message)
		}
		if sendErr == nil {
			sendErr = sendContent(ctx, s.transport, message.Recipient, message.Subject, content)
			recipientRejected = errors.Is(sendErr, domain.ErrRecipientRejected)
			if sendErr != nil && protected && !recipientRejected {
				sendErr = errors.New("password link delivery failed")
			}
		}
		if sendErr == nil {
			markErr := s.messages.MarkDelivered(ctx, message.ID, message.Token)
			if errors.Is(markErr, ErrLeaseLost) {
				slog.WarnContext(ctx, "mailing_lease_lost", "type", message.Type, "message_id", message.ID)
				continue
			}
			if markErr != nil {
				return markErr
			}
			slog.InfoContext(ctx, "mailing_delivered", "type", message.Type)
			continue
		}
		dead := expiredOrInvalid || recipientRejected || message.Attempts >= defaultMaxAttempts
		retryAt := s.now().Add(s.backoff(message.Attempts))
		markErr := s.messages.MarkFailed(ctx, message.ID, message.Token, retryAt, storedError(sendErr), dead)
		if errors.Is(markErr, ErrLeaseLost) {
			slog.WarnContext(ctx, "mailing_lease_lost", "type", message.Type, "message_id", message.ID)
			continue
		}
		if markErr != nil {
			return markErr
		}
		attrs := append([]any{"type", message.Type, "message_id", message.ID, "attempts", message.Attempts, "dead", dead}, observability.ErrorAttrs(sendErr)...)
		slog.WarnContext(ctx, "mailing_send_failed", attrs...)
	}
	return nil
}

// storedError keeps a bounded transport error for the platform review screen.
// Logs never receive it: providers may echo addresses or credentials.
func storedError(err error) string {
	text := strings.TrimSpace(err.Error())
	if utf8.RuneCountInString(text) <= 300 {
		return text
	}
	return string([]rune(text)[:300])
}

type SettingView struct {
	domain.CatalogItem
	Active bool `json:"active"`
}

type SettingsView struct {
	// Enabled is the effective master state: kill-switch AND transport.
	Enabled   bool          `json:"enabled"`
	Transport string        `json:"transport"`
	Items     []SettingView `json:"items"`
}

// Settings returns the catalog with switches plus the effective transport
// state so the screen can explain why nothing is being sent.
func (s *Service) Settings(ctx context.Context) (SettingsView, error) {
	stored, err := s.settings.All(ctx)
	if err != nil {
		return SettingsView{}, mailingFailure(apperror.Unavailable, "mailing_unavailable", "No pudimos cargar los tipos de correo.")
	}
	enabled := s.master() && s.transport != nil && s.transport.Available()
	description := "sin transporte configurado"
	if s.transport != nil {
		description = s.transport.Describe()
	}
	items := make([]SettingView, 0, len(domain.Catalog()))
	for _, item := range domain.Catalog() {
		items = append(items, SettingView{CatalogItem: item, Active: stored[item.Type]})
	}
	return SettingsView{Enabled: enabled, Transport: description, Items: items}, nil
}

// SetActive toggles one cataloged type; unknown types are rejected.
func (s *Service) SetActive(ctx context.Context, kind string, active bool) error {
	if !domain.ValidType(kind) {
		return mailingFailure(apperror.NotFound, "mailing_type_not_found", "Ese tipo de correo no existe.")
	}
	exists, err := s.settings.SetActive(ctx, kind, active)
	if err != nil {
		return mailingFailure(apperror.Unavailable, "mailing_unavailable", "No pudimos guardar el estado del tipo de correo.")
	}
	if !exists {
		return mailingFailure(apperror.NotFound, "mailing_type_not_found", "Ese tipo de correo no existe.")
	}
	return nil
}

type MessageFilter struct {
	Status, Query string
	Page, Size    int
}

type MessageView struct {
	ID          string     `json:"id"`
	Type        string     `json:"type"`
	Recipient   string     `json:"recipient"`
	Subject     string     `json:"subject"`
	Status      string     `json:"status"`
	Attempts    int        `json:"attempts"`
	LastError   *string    `json:"lastError"`
	CreatedAt   time.Time  `json:"createdAt"`
	DeliveredAt *time.Time `json:"deliveredAt"`
}

type MessagePage struct {
	Items    []MessageView `json:"items"`
	Total    int           `json:"total"`
	Page     int           `json:"page"`
	PageSize int           `json:"pageSize"`
}

func (s *Service) Messages(ctx context.Context, filter MessageFilter) (MessagePage, error) {
	if filter.Status != "" && filter.Status != "pending" && filter.Status != "delivered" && filter.Status != "dead" {
		return MessagePage{}, mailingFailure(apperror.Invalid, "invalid_mailing_status", "Filtra por pendiente, entregado o agotado.")
	}
	if filter.Size < 1 || filter.Size > 100 {
		filter.Size = 20
	}
	if filter.Page < 1 {
		filter.Page = 1
	}
	out, err := s.messages.List(ctx, filter)
	if err != nil {
		return MessagePage{}, mailingFailure(apperror.Unavailable, "mailing_unavailable", "No pudimos cargar los correos enviados.")
	}
	return out, nil
}
