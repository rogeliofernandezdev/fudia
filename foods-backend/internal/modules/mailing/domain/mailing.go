// Package mailing defines the platform email catalog and templates.
package domain

import (
	"strings"
	"time"
)

// Cataloged email types control the settings switch and template selection.
const (
	TypeSignup           = "signup"
	TypePasswordRecovery = "password_recovery"
	TypeOpsAlert         = "ops_alert"
)

type CatalogItem struct {
	Type        string `json:"type"`
	Label       string `json:"label"`
	Description string `json:"description"`
}

// Catalog is the only source of valid types; new types require a migration.
func Catalog() []CatalogItem {
	return []CatalogItem{
		{Type: TypeSignup, Label: "Registro de usuario", Description: "Activación por correo y bienvenida al registrar una cuenta."},
		{Type: TypePasswordRecovery, Label: "Recuperación de contraseña", Description: "Enlace temporal para que el usuario restablezca su contraseña."},
		{Type: TypeOpsAlert, Label: "Alertas operativas", Description: "Avisa al equipo de plataforma cuando una condición crítica se cumple."},
	}
}

func ValidType(value string) bool {
	for _, item := range Catalog() {
		if item.Type == value {
			return true
		}
	}
	return false
}

func CatalogItemFor(value string) (CatalogItem, bool) {
	for _, item := range Catalog() {
		if item.Type == value {
			return item, true
		}
	}
	return CatalogItem{}, false
}

// ValidRecipient keeps a conservative email shape; delivery errors are the
// transport's business, malformed input never reaches it.
func ValidRecipient(value string) bool {
	value = strings.TrimSpace(strings.ToLower(value))
	if len(value) < 3 || len(value) > 254 || strings.ContainsAny(value, " \t\r\n") {
		return false
	}
	at := strings.IndexByte(value, '@')
	return at > 0 && at < len(value)-1 && !strings.Contains(value[at+1:], "@")
}

// Content is the rendered email. Every message has a plain-text version.
type Content struct {
	Subject string
	Body    string
	HTML    string
}

// ClaimedMessage is a due message leased to a dispatcher.
// Attempts already counts this claim; Token fences the result writes.
type ClaimedMessage struct {
	ID, Type, Recipient, Subject, Body string
	Attempts                           int
	Token                              string
}

const templateFooter = "\n\n— Fudia\nEste correo es operativo; no respondas a esta dirección."

// Render builds subject and body for a cataloged type. Data keys are fixed
// per type; unknown keys are ignored so future templates stay compatible.
func Render(kind string, data map[string]string) (Content, error) {
	get := func(key string) string { return strings.TrimSpace(data[key]) }
	switch kind {
	case TypeSignup:
		name := get("name")
		organization := get("organization")
		if organization == "" {
			organization = "tu empresa"
		}
		if link := get("link"); link != "" {
			return renderActivation(name, organization, link)
		}
		link := get("appLink")
		if link == "" {
			link = "la aplicación de administración de FudIA"
		} else {
			link = link + "\n\nSi no puedes abrir el enlace, inicia sesión desde la aplicación de administración de FudIA."
		}
		greeting := personalGreeting(name)
		prefix := ""
		if greeting != "" {
			prefix = greeting + "\n\n"
		}
		return Content{
			Subject: "Bienvenido a Fudia · " + organization,
			Body: prefix +
				"Te registraron en FudIA para trabajar en " + organization + ".\n\n" +
				"Inicia sesión con tu correo y la contraseña que te compartió quien te registró:\n" + link + "\n\n" +
				"Si no esperabas este correo, avisa a tu administrador o ignóralo." + templateFooter,
		}, nil
	case TypePasswordRecovery:
		name := get("name")
		organization := get("organization")
		if organization == "" {
			organization = "tu empresa"
		}
		if link := get("link"); link != "" {
			return renderPasswordRecovery(name, organization, link)
		}
		greeting := personalGreeting(name)
		prefix := ""
		if greeting != "" {
			prefix = greeting + "\n\n"
		}
		return Content{
			Subject: recoverySubject,
			Body: prefix +
				"Recibimos una solicitud para restablecer tu contraseña en " + organization + ". Usa el enlace que te compartirá la pantalla de recuperación.\n\n" +
				"Si no fuiste tú, ignora este correo: tu contraseña no cambia." + templateFooter,
		}, nil
	case TypeOpsAlert:
		condition := get("condition")
		if condition == "" {
			condition = "Condición operativa"
		}
		detail := get("detail")
		if detail == "" {
			detail = "Revisa el panel de métricas del backend."
		}
		at := get("detectedAt")
		if at == "" {
			at = time.Now().UTC().Format("2006-01-02 15:04 MST")
		}
		if get("state") == "resolved" {
			return Content{
				Subject: "Fudia · Resuelta: " + condition,
				Body: "Una condición operativa avisada antes dejó de cumplirse.\n\n" +
					"Condición: " + condition + "\n" +
					"Detalle: " + detail + "\n" +
					"Resuelta: " + at + "\n\n" +
					"Consulta las métricas del backend (GET /internal/operations/metrics) para confirmar el estado." + templateFooter,
			}, nil
		}
		return Content{
			Subject: "Fudia · " + condition,
			Body: "Se cumplió una condición operativa que exige revisión.\n\n" +
				"Condición: " + condition + "\n" +
				"Detalle: " + detail + "\n" +
				"Detectada: " + at + "\n\n" +
				"Consulta las métricas del backend (GET /internal/operations/metrics) para confirmar el estado." + templateFooter,
		}, nil
	default:
		return Content{}, ErrUnknownType
	}
}

type stringError string

func (e stringError) Error() string { return string(e) }

const ErrUnknownType = stringError("mailing type not cataloged")

// ErrRecipientRejected marks a hard bounce or a suppression at the provider.
const ErrRecipientRejected = stringError("El proveedor rechazó el envío de forma permanente.")
