package realtime

import (
	"net/http"

	"github.com/foods-platform/foods-backend/internal/platform/httpapi"
	"github.com/foods-platform/foods-backend/internal/platform/livestate"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

// Path devuelve credenciales Firestore en una respuesta finita.
const Path = "/v1/admin/events"

// Events exposes authorized Firestore bootstrap callbacks. It never streams SSE.
type Events struct {
	Bootstrap       func(http.ResponseWriter, *http.Request, requestscope.Scope)
	PublicBootstrap func(http.ResponseWriter, *http.Request, requestscope.Scope, []string)
	PublicRead      func(http.ResponseWriter, *http.Request, requestscope.Scope, string, any)
	Projector       *livestate.Projector
}

func (e Events) Serve(w http.ResponseWriter, r *http.Request) {
	s, ok := httpapi.Scope(w, r)
	if !ok {
		return
	}
	if e.Bootstrap == nil {
		httpapi.Fail(w, 503, "live_unavailable", "Las actualizaciones en vivo no están disponibles.")
		return
	}
	e.Bootstrap(w, r, s)
}
func (e Events) ServeScoped(w http.ResponseWriter, r *http.Request, s requestscope.Scope, _ func(string) bool, _ func() bool, topics ...string) {
	if e.PublicBootstrap == nil || len(topics) == 0 {
		httpapi.Fail(w, 503, "live_unavailable", "Las actualizaciones en vivo no están disponibles.")
		return
	}
	e.PublicBootstrap(w, r, s, topics)
}
