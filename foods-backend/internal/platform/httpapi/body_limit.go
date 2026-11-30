package httpapi

import (
	"bytes"
	"io"
	"net/http"
	"os"
	"regexp"
	"strconv"
)

// DefaultMaxBodyBytes bounds every JSON request (FUDIA_MAX_BODY_BYTES).
const DefaultMaxBodyBytes int64 = 1 << 20

// DefaultMaxUploadBodyBytes bounds multipart uploads served by the API itself
// (5 MB image plus multipart overhead; FUDIA_MAX_UPLOAD_BODY_BYTES).
const DefaultMaxUploadBodyBytes int64 = 6 << 20

// uploadRoutes stream their body with the larger limit instead of buffering it.
var uploadRoutes = []*regexp.Regexp{
	regexp.MustCompile(`^/v1/admin/products/[^/]+/image$`),
}

// BodyLimits holds the configured limits.
type BodyLimits struct {
	Default int64
	Upload  int64
}

// BodyLimitsFromEnv reads FUDIA_MAX_BODY_BYTES and FUDIA_MAX_UPLOAD_BODY_BYTES.
func BodyLimitsFromEnv() BodyLimits {
	read := func(name string, fallback int64) int64 {
		if n, err := strconv.ParseInt(os.Getenv(name), 10, 64); err == nil && n > 0 {
			return n
		}
		return fallback
	}
	return BodyLimits{Default: read("FUDIA_MAX_BODY_BYTES", DefaultMaxBodyBytes), Upload: read("FUDIA_MAX_UPLOAD_BODY_BYTES", DefaultMaxUploadBodyBytes)}
}

func tooLarge(w http.ResponseWriter) {
	w.Header().Set("Connection", "close")
	Fail(w, http.StatusRequestEntityTooLarge, "request_too_large", "La solicitud supera el tamaño permitido.")
}

// LimitBodies rejects oversized bodies with 413 before any handler decodes
// them. JSON bodies are read up to the limit and replayed to the handler (so a
// chunked body cannot bypass the limit); upload routes keep streaming with
// http.MaxBytesReader and their own validation.
func LimitBodies(limits BodyLimits, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Body == nil || r.Body == http.NoBody {
			next.ServeHTTP(w, r)
			return
		}
		max := limits.Default
		upload := false
		for _, route := range uploadRoutes {
			if route.MatchString(r.URL.Path) {
				max, upload = limits.Upload, true
				break
			}
		}
		if r.ContentLength > max {
			tooLarge(w)
			return
		}
		if upload {
			r.Body = http.MaxBytesReader(w, r.Body, max)
			next.ServeHTTP(w, r)
			return
		}
		body, err := io.ReadAll(io.LimitReader(r.Body, max+1))
		_ = r.Body.Close()
		if err != nil {
			Fail(w, http.StatusBadRequest, "invalid_request", "No pudimos leer la solicitud.")
			return
		}
		if int64(len(body)) > max {
			tooLarge(w)
			return
		}
		r.Body = io.NopCloser(bytes.NewReader(body))
		r.ContentLength = int64(len(body))
		next.ServeHTTP(w, r)
	})
}
