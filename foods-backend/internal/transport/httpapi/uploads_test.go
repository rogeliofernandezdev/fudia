package httpapi

import (
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestUploadsServeFilesWithoutDirectoryListing(t *testing.T) {
	root := t.TempDir()
	if err := os.MkdirAll(filepath.Join(root, "products"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "products", "plate.webp"), []byte("RIFFimage"), 0o600); err != nil {
		t.Fatal(err)
	}
	handler := uploadsHandler(root)
	for path, want := range map[string]int{
		"/uploads/products/plate.webp": 200,
		"/uploads/":                    404,
		"/uploads/products/":           404,
		"/uploads/products":            404,
		"/uploads/products/missing":    404,
		"/uploads/../go.mod":           404,
	} {
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest("GET", path, nil))
		if rec.Code != want {
			t.Errorf("%s: got %d, want %d (%s)", path, rec.Code, want, rec.Body.String())
		}
		if want == 200 && rec.Header().Get("X-Content-Type-Options") != "nosniff" {
			t.Errorf("%s: missing nosniff", path)
		}
	}
}
