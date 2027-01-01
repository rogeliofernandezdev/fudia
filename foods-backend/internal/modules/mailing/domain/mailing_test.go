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
	if content.Subject != "Bienvenido a FudIA" || !strings.Contains(content.Body, link) ||
		!strings.Contains(content.HTML, `src="https://fudia-os.com/brand/logo-mark.png"`) ||
		!strings.Contains(content.HTML, `src="https://fudia-os.com/images/hero-restaurants/kitchen.webp"`) ||
		!strings.Contains(content.HTML, `href="`+link+`"`) || !strings.Contains(content.HTML, "Crear mi contraseña") ||
		!strings.Contains(content.HTML, "Ana &lt;script&gt;") || !strings.Contains(content.HTML, ">A&amp;B</strong>") {
		t.Fatal("invalid activation email")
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
