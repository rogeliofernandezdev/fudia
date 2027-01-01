package application

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net"
	"net/url"
	"strings"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/mailing/contracts"
	"github.com/foods-platform/foods-backend/internal/modules/mailing/domain"
	"github.com/foods-platform/foods-backend/internal/platform/secretbox"
)

const protectedBodyPrefix = "fudia:password-link:"

type encryptedMailPart struct {
	Version    int
	Nonce      []byte
	Ciphertext []byte
}

type protectedBody struct {
	encryptedMailPart
	ExpiresAt time.Time
	HTML      *encryptedMailPart `json:",omitempty"`
}

func (s *Service) WithPasswordLinks(keys *secretbox.Keyring) *Service {
	s.linkKeys = keys
	return s
}

func passwordLinkKind(activation bool) string {
	if activation {
		return domain.TypeSignup
	}
	return domain.TypePasswordRecovery
}

func (s *Service) passwordLinkURL() *url.URL {
	if s.appLink == nil {
		return nil
	}
	u, err := url.Parse(strings.TrimSpace(s.appLink()))
	if err != nil || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || (u.Path != "" && u.Path != "/") {
		return nil
	}
	host := u.Hostname()
	if u.Scheme != "https" && !(u.Scheme == "http" && (host == "localhost" || net.ParseIP(host).IsLoopback())) {
		return nil
	}
	u.Path = "/establecer-contrasena"
	return u
}

func (s *Service) PasswordLinksAvailable(ctx context.Context, activation bool) (bool, error) {
	if s.linkKeys == nil || s.passwordLinkURL() == nil || !s.master() || s.transport == nil || !s.transport.Available() {
		return false, nil
	}
	return s.settings.Active(ctx, passwordLinkKind(activation))
}

func (s *Service) QueuePasswordLink(ctx context.Context, in contracts.PasswordLink) error {
	u := s.passwordLinkURL()
	if u == nil || !domain.ValidRecipient(in.Email) {
		return errors.New("invalid password link destination")
	}
	// The fragment reaches the browser without appearing in HTTP access logs.
	u.Fragment = "token=" + in.Token
	kind := passwordLinkKind(in.Activation)
	content, err := domain.Render(kind, map[string]string{
		"name": in.Name, "organization": in.Organization, "link": u.String(),
	})
	if err != nil {
		return err
	}
	recipient := strings.ToLower(strings.TrimSpace(in.Email))
	aad := linkAssociatedData(kind, recipient, in.ExpiresAt)
	version, nonce, ciphertext, err := s.linkKeys.Seal([]byte(content.Body), aad)
	if err != nil {
		return err
	}
	protected := protectedBody{encryptedMailPart: encryptedMailPart{version, nonce, ciphertext}, ExpiresAt: in.ExpiresAt}
	if content.HTML != "" {
		version, nonce, ciphertext, err = s.linkKeys.Seal([]byte(content.HTML), append(aad, "\nhtml"...))
		if err != nil {
			return err
		}
		protected.HTML = &encryptedMailPart{version, nonce, ciphertext}
	}
	body, err := json.Marshal(protected)
	if err != nil {
		return err
	}
	return s.messages.Enqueue(ctx, kind, recipient, content.Subject, protectedBodyPrefix+base64.RawStdEncoding.EncodeToString(body))
}

func linkAssociatedData(kind, recipient string, expiresAt time.Time) []byte {
	return []byte(kind + "\n" + recipient + "\n" + expiresAt.UTC().Format(time.RFC3339Nano))
}

func (s *Service) openPasswordLink(message domain.ClaimedMessage) (domain.Content, bool, error) {
	var content domain.Content
	raw, err := base64.RawStdEncoding.DecodeString(strings.TrimPrefix(message.Body, protectedBodyPrefix))
	var body protectedBody
	if err != nil || json.Unmarshal(raw, &body) != nil || len(body.Nonce) != 12 {
		return content, true, errors.New("invalid protected mailing content")
	}
	if !s.now().Before(body.ExpiresAt) {
		return content, true, errors.New("password link expired")
	}
	aad := linkAssociatedData(message.Type, message.Recipient, body.ExpiresAt)
	plaintext, err := s.linkKeys.Open(body.Version, body.Nonce, body.Ciphertext, aad)
	if err != nil {
		return content, false, err
	}
	content.Body = string(plaintext)
	if body.HTML != nil {
		if len(body.HTML.Nonce) != 12 {
			return content, true, errors.New("invalid protected mailing HTML")
		}
		html, err := s.linkKeys.Open(body.HTML.Version, body.HTML.Nonce, body.HTML.Ciphertext, append(aad, "\nhtml"...))
		if err != nil {
			return content, false, err
		}
		content.HTML = string(html)
	}
	return content, false, nil
}
