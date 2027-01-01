package domain

import (
	_ "embed"
	"html/template"
	"strings"
)

const (
	activationSubject = "Bienvenido a FudIA"
	activationIntro   = "Ya puedes configurar tu acceso a"
	activationAction  = "Crear mi contraseña"
	activationExpiry  = "Este enlace vence en 24 horas y solo se puede usar una vez."
	activationSignoff = "El equipo de FudIA"
	activationNotice  = "Si no esperabas este correo, puedes ignorarlo."
)

//go:embed activation.html
var activationHTML string

var activationTemplate = template.Must(template.New("activation").Parse(activationHTML))

func renderActivation(name, organization, link string) (Content, error) {
	var body strings.Builder
	err := activationTemplate.Execute(&body, struct {
		Name, Organization, Link, Subject, Intro, Action, Expiry, Signoff, Notice string
	}{
		Name: name, Organization: organization, Link: link, Subject: activationSubject,
		Intro: activationIntro, Action: activationAction, Expiry: activationExpiry,
		Signoff: activationSignoff, Notice: activationNotice,
	})
	if err != nil {
		return Content{}, err
	}
	return Content{
		Subject: activationSubject,
		Body: "Hola, " + name + ":\n\n" + activationIntro + " " + organization + ".\n\n" +
			activationAction + "\n" + link + "\n\n" + activationExpiry + "\n\n" + activationSignoff + "\n\n" + activationNotice,
		HTML: body.String(),
	}, nil
}
