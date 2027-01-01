package application

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"net/mail"
	"strings"
	"time"
	"unicode/utf8"

	audit "github.com/foods-platform/foods-backend/internal/modules/audit/application"
	"github.com/foods-platform/foods-backend/internal/modules/identity/contracts"
	mailing "github.com/foods-platform/foods-backend/internal/modules/mailing/contracts"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
)

type PasswordLinkAccount struct {
	contracts.Invitation
	Activation bool
}

type PasswordLinkRepository interface {
	LockPasswordLinkAccounts(context.Context, string) ([]PasswordLinkAccount, error)
	PutPasswordLink(context.Context, string, []byte, time.Time) (bool, error)
	LockPasswordLinkUser(context.Context, []byte) (requestscope.Scope, error)
	ConsumePasswordLink(context.Context, requestscope.Scope, []byte, string) (bool, error)
}

type PasswordLinks struct {
	repo        PasswordLinkRepository
	work        unitofwork.Manager
	credentials interface {
		Token() (string, error)
		Hash(string) (string, error)
	}
	mailer mailing.PasswordLinkSender
	audit  audit.Repository
}

func NewPasswordLinks(repo PasswordLinkRepository, work unitofwork.Manager, credentials interface {
	Token() (string, error)
	Hash(string) (string, error)
}, mailer mailing.PasswordLinkSender, audit audit.Repository) *PasswordLinks {
	return &PasswordLinks{repo: repo, work: work, credentials: credentials, mailer: mailer, audit: audit}
}

func validAccountEmail(email string) bool {
	address, err := mail.ParseAddress(email)
	return len(email) <= 254 && err == nil && address.Address == email
}

func ActivationEmailUnavailable() error {
	return apperror.New(apperror.Unavailable, "activation_email_unavailable", "El correo de activación no está disponible. Intenta nuevamente o asigna una contraseña manual.")
}

func (s *PasswordLinks) Invite(ctx context.Context, in contracts.Invitation) error {
	if !validAccountEmail(in.Email) {
		return apperror.New(apperror.Invalid, "invalid_email", "Ingresa un correo electrónico válido para enviar la activación.")
	}
	ready, err := s.mailer.PasswordLinksAvailable(ctx, true)
	if err != nil || !ready || s.queue(ctx, PasswordLinkAccount{Invitation: in, Activation: true}) != nil {
		return ActivationEmailUnavailable()
	}
	return nil
}

func (s *PasswordLinks) Request(ctx context.Context, email string) error {
	email = strings.ToLower(strings.TrimSpace(email))
	if !validAccountEmail(email) {
		return apperror.New(apperror.Invalid, "invalid_email", "Ingresa un correo electrónico válido.")
	}
	unavailable := apperror.New(apperror.Unavailable, "password_request_unavailable", "No pudimos procesar la solicitud. Intenta nuevamente.")
	tx, err := s.work.Begin(ctx, unitofwork.Options{})
	if err != nil {
		return unavailable
	}
	defer tx.Rollback(ctx)
	txCtx := tx.Context()
	activationReady, err := s.mailer.PasswordLinksAvailable(txCtx, true)
	if err != nil {
		return unavailable
	}
	recoveryReady, err := s.mailer.PasswordLinksAvailable(txCtx, false)
	if err != nil {
		return unavailable
	}
	if !activationReady && !recoveryReady {
		return unavailable
	}
	accounts, err := s.repo.LockPasswordLinkAccounts(txCtx, email)
	if err != nil {
		return unavailable
	}
	for _, account := range accounts {
		if (account.Activation && activationReady) || (!account.Activation && recoveryReady) {
			if err = s.queue(txCtx, account); err != nil {
				return unavailable
			}
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return unavailable
	}
	return nil
}

func (s *PasswordLinks) queue(ctx context.Context, account PasswordLinkAccount) error {
	token, err := s.credentials.Token()
	if err != nil {
		return err
	}
	duration := time.Hour
	if account.Activation {
		duration = 24 * time.Hour
	}
	expiresAt := time.Now().Add(duration)
	hash := sha256.Sum256([]byte(token))
	written, err := s.repo.PutPasswordLink(ctx, account.UserID, hash[:], expiresAt)
	if err != nil || !written {
		return err
	}
	return s.mailer.QueuePasswordLink(ctx, mailing.PasswordLink{
		Name: account.Name, Email: account.Email, Organization: account.Organization,
		Token: token, Activation: account.Activation, ExpiresAt: expiresAt,
	})
}

func (s *PasswordLinks) Confirm(ctx context.Context, token, password string) error {
	invalidLink := apperror.New(apperror.Invalid, "invalid_password_link", "Este enlace venció o ya fue usado. Solicita uno nuevo.")
	if len(token) != 43 {
		return invalidLink
	}
	if raw, err := base64.RawURLEncoding.Strict().DecodeString(token); err != nil || len(raw) != 32 {
		return invalidLink
	}
	if utf8.RuneCountInString(password) < 8 || len(password) > 72 {
		return apperror.New(apperror.Invalid, "invalid_password", "La contraseña debe tener al menos 8 caracteres y no superar 72 bytes.")
	}
	unavailable := apperror.New(apperror.Unavailable, "password_change_unavailable", "No pudimos guardar tu contraseña. Intenta nuevamente.")
	tx, err := s.work.Begin(ctx, unitofwork.Options{})
	if err != nil {
		return unavailable
	}
	defer tx.Rollback(ctx)
	txCtx := tx.Context()
	digest := sha256.Sum256([]byte(token))
	user, err := s.repo.LockPasswordLinkUser(txCtx, digest[:])
	if errors.Is(err, ErrNotFound) {
		return invalidLink
	}
	if err != nil {
		return unavailable
	}
	hash, err := s.credentials.Hash(password)
	if err != nil {
		return unavailable
	}
	changed, err := s.repo.ConsumePasswordLink(txCtx, user, digest[:], hash)
	if err != nil {
		return unavailable
	}
	if !changed {
		return invalidLink
	}
	if err = s.audit.Record(txCtx, user, "user.password_link_confirmed", "user", user.UserID); err != nil {
		return unavailable
	}
	if err = tx.Commit(ctx); err != nil {
		return unavailable
	}
	return nil
}
