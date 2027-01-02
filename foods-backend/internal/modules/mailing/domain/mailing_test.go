package domain

import (
	"strings"
	"testing"
)

func TestCatalogMatchesTypes(t *testing.T) {
	if len(Catalog()) != 3 {
		t.Fatalf("catalog size=%d", len(Catalog()))
	}
	for _, kind := range []string{TypeSignup, TypePasswordRecovery, TypeOpsAlert} {
		if !ValidType(kind) {
			t.Fatalf("type %q should be cataloged", kind)
		}
	}
	if ValidType("newsletter") {
		t.Fatal("uncataloged types must be rejected")
	}
}

func TestValidRecipient(t *testing.T) {
	for _, address := range []string{"ana@fudia.app", " Ana@Restaurante.PE ", "a.b+c@sub.example.com"} {
		if !ValidRecipient(address) {
			t.Fatalf("%q should be valid", address)
		}
	}
	for _, address := range []string{"", "sin-arroba", "@nope", "dos@arrobas@x", "con espacio@x.com", "a@b@c"} {
		if ValidRecipient(address) {
			t.Fatalf("%q should be invalid", address)
		}
	}
}

func TestRenderSignup(t *testing.T) {
	content, err := Render(TypeSignup, map[string]string{"name": "Ana Quispe", "organization": "Pollería Don Raúl", "appLink": "https://admin.fudia.app"})
	if err != nil {
		t.Fatal(err)
	}
	if content.Subject != "Bienvenido a Fudia · Pollería Don Raúl" {
		t.Fatalf("subject=%q", content.Subject)
	}
	for _, fragment := range []string{"Ana Quispe", "Pollería Don Raúl", "https://admin.fudia.app", "no respondas"} {
		if !contains(content.Body, fragment) {
			t.Fatalf("body missing %q: %q", fragment, content.Body)
		}
	}
}

func TestRenderActivationEscapesUserDataAndKeepsTheLink(t *testing.T) {
	const link = "https://admin.example.test/establecer-contrasena#token=abc"
	content, err := Render(TypeSignup, map[string]string{"name": "Ana <script>", "organization": "A&B", "link": link})
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		`src="https://fudia-os.com/brand/logo-mark.png"`,
		`src="https://fudia-os.com/images/restaurant-ambiance.jpg"`,
		`href="` + link + `"`,
		">Crear mi contraseña</a>",
		"Hola, Ana &lt;script&gt;:",
		">A&amp;B</strong>",
	} {
		if !strings.Contains(content.HTML, want) {
			t.Fatalf("activation HTML missing %q", want)
		}
	}
	if strings.Contains(content.HTML, ">"+link+"</a>") {
		t.Fatal("activation HTML should not display the raw token link outside the CTA button")
	}
	if content.Subject != "Bienvenido a FudIA" || !strings.Contains(content.Body, link) || !strings.Contains(content.Body, "Hola, Ana <script>:") {
		t.Fatalf("invalid activation plain text: subject=%q body=%q", content.Subject, content.Body)
	}
}

func TestRenderActivationOmitsIncoherentOrEmptyGreeting(t *testing.T) {
	const link = "https://admin.example.test/establecer-contrasena#token=abc"
	for _, genericName := range []string{"", "   ", "el equipo", "Equipo FudIA", "  equipo   fudia  ", "El equipo de FudIA", "FudIA"} {
		content, err := Render(TypeSignup, map[string]string{"name": genericName, "organization": "Cebichería La Mar", "link": link})
		if err != nil {
			t.Fatalf("name=%q err=%v", genericName, err)
		}
		if strings.Contains(content.HTML, "Hola,") || strings.Contains(content.Body, "Hola,") {
			t.Fatalf("generic name %q must not render a self-greeting: body=%q", genericName, content.Body)
		}
		if !strings.Contains(content.HTML, ">Cebichería La Mar</strong>") {
			t.Fatalf("missing organization for name=%q", genericName)
		}
	}
}

func TestRenderPasswordRecoveryBuildsBrandedHTML(t *testing.T) {
	const link = "https://admin.example.test/establecer-contrasena#token=xyz"
	content, err := Render(TypePasswordRecovery, map[string]string{"name": "Carlos Mendoza", "organization": "Pollería Don Raúl", "link": link})
	if err != nil {
		t.Fatal(err)
	}
	if content.Subject != "Recupera tu acceso a FudIA" {
		t.Fatalf("subject=%q", content.Subject)
	}
	for _, want := range []string{
		`src="https://fudia-os.com/brand/logo-mark.png"`,
		`href="` + link + `"`,
		">Restablecer contraseña</a>",
		"Hola, Carlos Mendoza:",
		">Pollería Don Raúl</strong>",
	} {
		if !strings.Contains(content.HTML, want) {
			t.Fatalf("recovery HTML missing %q", want)
		}
	}
	if !strings.Contains(content.Body, link) || !strings.Contains(content.Body, "Hola, Carlos Mendoza:") {
		t.Fatalf("invalid recovery plain text: %q", content.Body)
	}
}

func TestRenderOpsAlert(t *testing.T) {
	content, err := Render(TypeOpsAlert, map[string]string{"condition": "Bandeja de salida estancada", "detail": "600 segundos", "detectedAt": "2026-11-29T12:00:00Z"})
	if err != nil {
		t.Fatal(err)
	}
	if content.Subject != "Fudia · Bandeja de salida estancada" {
		t.Fatalf("subject=%q", content.Subject)
	}
	for _, fragment := range []string{"Bandeja de salida estancada", "600 segundos", "2026-11-29T12:00:00Z"} {
		if !contains(content.Body, fragment) {
			t.Fatalf("body missing %q", fragment)
		}
	}
}

func TestRenderUnknownType(t *testing.T) {
	if _, err := Render("newsletter", nil); err == nil {
		t.Fatal("uncataloged type must fail")
	}
}

func contains(haystack, needle string) bool { return strings.Contains(haystack, needle) }
