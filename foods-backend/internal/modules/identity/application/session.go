package application

import (
	"context"
	"crypto/sha256"
	"errors"
	"github.com/foods-platform/foods-backend/internal/modules/identity/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"strings"
	"time"
)

var ErrNotFound = errors.New("identity not found")

// SessionRepository is the persistence port. It knows neither HTTP nor cookies.
type SessionRepository interface {
	Candidates(context.Context, string) ([]domain.Candidate, error)
	FirstLocation(context.Context, domain.Candidate) (string, error)
	CreateSession(context.Context, domain.Session) error
	RevokeSession(context.Context, []byte) error
	// SessionAccess resuelve sesión, administrador de plataforma y permisos del
	// local en una sola consulta.
	SessionAccess(context.Context, []byte) (requestscope.Scope, domain.Access, error)
	IsPlatformAdmin(context.Context, string) (bool, error)
	HasPermission(context.Context, requestscope.Scope, string) (bool, error)
	// HasPermissionInLocation checks a permission in a local of the session's
	// company, active or not; a local of another company never matches.
	HasPermissionInLocation(context.Context, requestscope.Scope, string, string) (bool, error)
}
type Credentials interface {
	Matches(hash, password string) bool
	Token() (string, error)
}
type Service struct {
	repository  SessionRepository
	credentials Credentials
	now         func() time.Time
}

func New(repository SessionRepository, credentials Credentials) *Service {
	return &Service{repository, credentials, time.Now}
}
func (s *Service) Login(ctx context.Context, email, password string) (domain.LoginResult, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	var out domain.LoginResult
	if email == "" || password == "" {
		return out, apperror.New(apperror.Invalid, "invalid_request", "Correo y contraseña son obligatorios.")
	}
	candidates, err := s.repository.Candidates(ctx, email)
	if err != nil {
		return out, unavailable("No pudimos validar la cuenta.")
	}
	matches := []domain.Candidate{}
	for _, c := range candidates {
		if s.credentials.Matches(c.Hash, password) {
			matches = append(matches, c)
		}
	}
	if len(matches) == 0 {
		return out, apperror.New(apperror.Unauthenticated, "invalid_credentials", "Correo o contraseña incorrectos.")
	}
	if len(matches) > 1 {
		return out, apperror.New(apperror.Conflict, "ambiguous_account", "Ese correo pertenece a más de una cuenta con la misma contraseña. Solicita al administrador diferenciar el acceso.")
	}
	c := matches[0]
	location, err := s.repository.FirstLocation(ctx, c)
	if errors.Is(err, ErrNotFound) {
		return out, apperror.New(apperror.Forbidden, "account_without_access", "Tu cuenta no tiene un rol activo en ningún local. Contacta a un administrador.")
	}
	if err != nil {
		return out, unavailable("No pudimos determinar tu local de trabajo.")
	}
	token, err := s.credentials.Token()
	if err != nil {
		return out, sessionError()
	}
	hash := sha256.Sum256([]byte(token))
	err = s.repository.CreateSession(ctx, domain.Session{Hash: hash[:], UserID: c.UserID, OrganizationID: c.OrganizationID, LocationID: location, PasswordHash: c.Hash, ExpiresAt: s.now().Add(12 * time.Hour)})
	if errors.Is(err, ErrNotFound) {
		return out, apperror.New(apperror.Unauthenticated, "invalid_credentials", "Correo o contraseña incorrectos.")
	}
	if err != nil {
		return out, sessionError()
	}
	return domain.LoginResult{Token: token, UserID: c.UserID, Name: c.Name, PlatformAdmin: c.PlatformAdmin, ExpiresIn: 43200}, nil
}
func (s *Service) AuthorizeSupervisor(ctx context.Context, sc requestscope.Scope, email, password, permission string) (string, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	if email == "" || password == "" {
		return "", apperror.New(apperror.Invalid, "invalid_supervisor_credentials", "Ingresa el correo y la contraseña del supervisor.")
	}
	candidates, err := s.repository.Candidates(ctx, email)
	if err != nil {
		return "", unavailable("No pudimos validar las credenciales del supervisor.")
	}
	var matched *domain.Candidate
	for i := range candidates {
		c := candidates[i]
		if c.OrganizationID == sc.OrganizationID && s.credentials.Matches(c.Hash, password) {
			if matched != nil {
				return "", apperror.New(apperror.Conflict, "ambiguous_account", "Ese correo coincide con más de una cuenta. Solicita al administrador diferenciar el acceso.")
			}
			cCopy := c
			matched = &cCopy
		}
	}
	if matched == nil {
		return "", apperror.New(apperror.Unauthenticated, "invalid_supervisor_credentials", "Correo o contraseña del supervisor incorrectos.")
	}
	supervisorScope := requestscope.Scope{OrganizationID: sc.OrganizationID, LocationID: sc.LocationID, UserID: matched.UserID}
	allowed, err := s.repository.HasPermission(ctx, supervisorScope, permission)
	if err != nil {
		return "", unavailable("No pudimos validar los permisos del supervisor.")
	}
	if !allowed {
		return "", apperror.New(apperror.Forbidden, "supervisor_forbidden", "El supervisor indicado no tiene permiso para autorizar esta operación en este local.")
	}
	return matched.UserID, nil
}
func (s *Service) Logout(ctx context.Context, token string) error {
	if token == "" {
		return nil
	}
	hash := sha256.Sum256([]byte(token))
	if s.repository.RevokeSession(ctx, hash[:]) != nil {
		return unavailable("No pudimos cerrar la sesión. Intenta nuevamente.")
	}
	return nil
}
func (s *Service) Authenticate(ctx context.Context, token string) (requestscope.Scope, domain.Access, error) {
	if token == "" {
		return requestscope.Scope{}, domain.Access{}, apperror.New(apperror.Unauthenticated, "unauthenticated", "Inicia sesión para continuar.")
	}
	hash := sha256.Sum256([]byte(token))
	return s.AuthenticateHash(ctx, hash[:])
}

// AuthenticateHash revalidates a server-stored live subscription. It accepts
// only the SHA-256 session reference; no reusable bearer token is persisted.
func (s *Service) AuthenticateHash(ctx context.Context, hash []byte) (requestscope.Scope, domain.Access, error) {
	scope, access, err := s.repository.SessionAccess(ctx, hash)
	if errors.Is(err, ErrNotFound) {
		return scope, access, apperror.New(apperror.Unauthenticated, "session_expired", "Tu sesión venció. Ingresa nuevamente.")
	}
	if err != nil {
		return scope, access, unavailable("No pudimos validar la sesión.")
	}
	return scope, access, nil
}

type accessKey struct{}
type scopedAccess struct {
	scope  requestscope.Scope
	access domain.Access
}

// WithAccess guarda en la petición los permisos leídos al autenticar. Authorize
// solo los usa para ese mismo alcance de empresa, local y usuario.
func WithAccess(ctx context.Context, scope requestscope.Scope, access domain.Access) context.Context {
	return context.WithValue(ctx, accessKey{}, scopedAccess{scope, access})
}
func (s *Service) Authorize(ctx context.Context, scope requestscope.Scope, permission string) error {
	if cached, ok := ctx.Value(accessKey{}).(scopedAccess); ok && cached.scope == scope {
		if cached.access.Allows(permission) {
			return nil
		}
		return forbidden(permission)
	}
	// Without access read at authentication (direct calls), keep the per-check lookups;
	// a failed platform lookup still checks tenant roles.
	if admin, err := s.repository.IsPlatformAdmin(ctx, scope.UserID); err == nil && admin {
		return nil
	}
	allowed, err := s.repository.HasPermission(ctx, scope, permission)
	if err != nil {
		return apperror.New(apperror.Unavailable, "permissions_unavailable", "No pudimos validar tus permisos.")
	}
	if !allowed {
		return forbidden(permission)
	}
	return nil
}

// AuthorizeAny autoriza si el usuario cuenta con al menos uno de los permisos indicados.
func (s *Service) AuthorizeAny(ctx context.Context, scope requestscope.Scope, permissions ...string) error {
	if len(permissions) == 0 {
		return nil
	}
	var lastErr error
	for _, permission := range permissions {
		err := s.Authorize(ctx, scope, permission)
		if err == nil {
			return nil
		}
		lastErr = err
	}
	return lastErr
}

// AuthorizeLocation exige el permiso también en el local objetivo cuando la ruta
// actúa sobre otro local de la empresa: tenerlo en el local de la sesión no basta.
// El administrador de empresa lo tiene en todos sus locales.
func (s *Service) AuthorizeLocation(ctx context.Context, scope requestscope.Scope, location, permission string) error {
	if err := s.Authorize(ctx, scope, permission); err != nil || location == scope.LocationID {
		return err
	}
	if cached, ok := ctx.Value(accessKey{}).(scopedAccess); ok && cached.scope == scope && cached.access.PlatformAdmin {
		return nil
	}
	if admin, err := s.repository.IsPlatformAdmin(ctx, scope.UserID); err == nil && admin {
		return nil
	}
	allowed, err := s.repository.HasPermissionInLocation(ctx, scope, location, permission)
	if err != nil {
		return apperror.New(apperror.Unavailable, "permissions_unavailable", "No pudimos validar tus permisos.")
	}
	if !allowed {
		if label := domain.PermissionLabel(permission); label != "" {
			return apperror.New(apperror.Forbidden, "forbidden", "Tu rol no incluye el permiso «"+label+"» en ese local. Pide a un administrador de la empresa que te lo asigne en Personal y roles.")
		}
		return apperror.New(apperror.Forbidden, "forbidden", "No tienes permisos para realizar esta acción en ese local.")
	}
	return nil
}

// forbidden nombra la acción que falta con la misma etiqueta del editor de roles,
// para que el usuario sepa qué pedir y a quién. El código sigue siendo «forbidden».
func forbidden(permission string) error {
	if label := domain.PermissionLabel(permission); label != "" {
		return apperror.New(apperror.Forbidden, "forbidden", "Tu rol no incluye el permiso «"+label+"». Pide a un administrador que lo agregue en Personal y roles.")
	}
	return apperror.New(apperror.Forbidden, "forbidden", "No tienes permisos para realizar esta acción.")
}
func unavailable(message string) error {
	return apperror.New(apperror.Unavailable, "session_unavailable", message)
}
func sessionError() error {
	return apperror.New(apperror.Internal, "session_error", "No se pudo iniciar la sesión.")
}
