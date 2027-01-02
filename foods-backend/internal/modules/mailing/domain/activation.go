package domain

import (
	_ "embed"
	"html/template"
	"strings"
)

const (
	activationSubject      = "Bienvenido a FudIA"
	activationHeading      = "Bienvenido a FudIA"
	activationBadge        = "Invitación de acceso"
	activationIntroStart   = "Tu cuenta para "
	activationIntroEnd     = " ya está lista. Crea tu contraseña para entrar al panel y gestionar tu restaurante desde un solo lugar."
	activationAction       = "Crear mi contraseña"
	activationExpiry       = "Enlace personal de un solo uso · Vence en 24 horas."
	activationSignoffIntro = "Con gusto te acompañamos en cada servicio,"
	activationNotice       = "Si no esperabas esta invitación, puedes ignorar este correo con tranquilidad."

	recoverySubject      = "Recupera tu acceso a FudIA"
	recoveryHeading      = "Restablece tu contraseña"
	recoveryBadge        = "Seguridad de cuenta"
	recoveryIntroStart   = "Recibimos una solicitud para cambiar la contraseña de tu cuenta en "
	recoveryIntroEnd     = ". Usa el botón para definir una nueva contraseña y volver a ingresar."
	recoveryAction       = "Restablecer contraseña"
	recoveryExpiry       = "Enlace personal de un solo uso · Vence en 1 hora."
	recoverySignoffIntro = "Estamos aquí para ayudarte,"
	recoveryNotice       = "Nunca compartas este enlace. Ningún integrante de FudIA te pedirá tu contraseña."

	emailSignoff = "El equipo de FudIA"
)

//go:embed activation.html
var transactionalHTML string

var transactionalTemplate = template.Must(template.New("transactional").Parse(transactionalHTML))

type emailHighlight struct {
	Color  string
	Title  string
	Detail string
}

type transactionalData struct {
	MSOContainerOpen  template.HTML
	MSOContainerClose template.HTML
	ShowHospitality   bool
	BadgeLabel        string
	BadgeBg           string
	BadgeBorder       string
	BadgeColor        string
	BandBg            string
	BandBorder        string
	Highlights        []emailHighlight
	Subject           string
	Preheader         string
	Heading           string
	Greeting          string
	IntroBefore       string
	Organization      string
	IntroAfter        string
	Link              string
	Action            string
	Expiry            string
	SignoffIntro      string
	Signoff           string
	Notice            string
}

const (
	msoContainerOpen  = template.HTML(`<!--[if mso]><table role="presentation" width="580" cellspacing="0" cellpadding="0" border="0"><tr><td><![endif]-->`)
	msoContainerClose = template.HTML(`<!--[if mso]></td></tr></table><![endif]-->`)
)

// personalGreeting returns a coherent salutation only when the recipient name
// identifies a person. Empty values and generic or self-referential brand
// placeholders (e.g. "Equipo FudIA", "el equipo") omit the salutation so the
// email never reads as FudIA greeting itself.
func personalGreeting(name string) string {
	clean := strings.TrimSpace(name)
	if clean == "" {
		return ""
	}
	normalized := strings.Join(strings.Fields(strings.ToLower(clean)), " ")
	switch normalized {
	case "el equipo", "equipo", "equipo fudia", "equipo fud ia", "el equipo de fudia", "fudia", "fud ia", "fudia os", "equipo fudia os":
		return ""
	}
	return "Hola, " + clean + ":"
}

func renderActivation(name, organization, link string) (Content, error) {
	return renderTransactional(transactionalData{
		ShowHospitality: true,
		BadgeLabel:      activationBadge,
		BadgeBg:         "#FFF5F0",
		BadgeBorder:     "#FFD3BF",
		BadgeColor:      "#E8480F",
		BandBg:          "#FFFBF8",
		BandBorder:      "#F4E9E1",
		Highlights: []emailHighlight{
			{Color: "#FF5B1F", Title: "Salón y cocina", Detail: "Mesas, pedidos y comandas en vivo."},
			{Color: "#10B981", Title: "Caja y cobros", Detail: "Turnos, pagos y comprobantes."},
			{Color: "#8B5CF6", Title: "Gestión diaria", Detail: "Carta, inventario y reportes."},
		},
		Subject:      activationSubject,
		Preheader:    "Activa tu acceso para " + organization + " y crea tu contraseña en FudIA.",
		Heading:      activationHeading,
		Greeting:     personalGreeting(name),
		IntroBefore:  activationIntroStart,
		Organization: organization,
		IntroAfter:   activationIntroEnd,
		Link:         link,
		Action:       activationAction,
		Expiry:       activationExpiry,
		SignoffIntro: activationSignoffIntro,
		Signoff:      emailSignoff,
		Notice:       activationNotice,
	})
}

func renderPasswordRecovery(name, organization, link string) (Content, error) {
	return renderTransactional(transactionalData{
		ShowHospitality: false,
		BadgeLabel:      recoveryBadge,
		BadgeBg:         "#F5F3FF",
		BadgeBorder:     "#DDD6FE",
		BadgeColor:      "#6D28D9",
		BandBg:          "#F8FAFC",
		BandBorder:      "#E5E7EB",
		Highlights: []emailHighlight{
			{Color: "#FF5B1F", Title: "Acceso inmediato", Detail: "Define tu nueva contraseña en segundos."},
			{Color: "#10B981", Title: "Sesiones protegidas", Detail: "Al confirmar se cierran accesos previos."},
			{Color: "#8B5CF6", Title: "¿No fuiste tú?", Detail: "Ignora este correo; nada cambia."},
		},
		Subject:      recoverySubject,
		Preheader:    "Usa este enlace temporal para restablecer tu contraseña en " + organization + ".",
		Heading:      recoveryHeading,
		Greeting:     personalGreeting(name),
		IntroBefore:  recoveryIntroStart,
		Organization: organization,
		IntroAfter:   recoveryIntroEnd,
		Link:         link,
		Action:       recoveryAction,
		Expiry:       recoveryExpiry,
		SignoffIntro: recoverySignoffIntro,
		Signoff:      emailSignoff,
		Notice:       recoveryNotice,
	})
}

func renderTransactional(data transactionalData) (Content, error) {
	data.MSOContainerOpen = msoContainerOpen
	data.MSOContainerClose = msoContainerClose
	var htmlBody strings.Builder
	if err := transactionalTemplate.Execute(&htmlBody, data); err != nil {
		return Content{}, err
	}
	var text strings.Builder
	if data.Greeting != "" {
		text.WriteString(data.Greeting)
		text.WriteString("\n\n")
	}
	text.WriteString(data.IntroBefore)
	text.WriteString(data.Organization)
	text.WriteString(data.IntroAfter)
	text.WriteString("\n\n")
	text.WriteString(data.Action)
	text.WriteString("\n")
	text.WriteString(data.Link)
	text.WriteString("\n\n")
	text.WriteString(data.Expiry)
	text.WriteString("\n\n")
	text.WriteString(data.SignoffIntro)
	text.WriteString("\n")
	text.WriteString(data.Signoff)
	text.WriteString("\n\n")
	text.WriteString(data.Notice)
	return Content{
		Subject: data.Subject,
		Body:    text.String(),
		HTML:    htmlBody.String(),
	}, nil
}
