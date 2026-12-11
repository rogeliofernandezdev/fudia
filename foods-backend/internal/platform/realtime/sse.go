package realtime

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/httpapi"
	"github.com/foods-platform/foods-backend/internal/platform/livestate"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

// Path es la ruta del canal en vivo. cmd/api la excluye del plazo de 30 s por
// petición y del aviso de petición lenta: es una conexión que queda abierta.
const Path = "/v1/admin/events"

// IsStreamPath runs before ServeMux matches a route. Tokens stay out of logs.
func IsStreamPath(path string) bool {
	if path == Path {
		return true
	}
	parts := strings.Split(strings.Trim(path, "/"), "/")
	return len(parts) == 5 && parts[0] == "v1" && parts[1] == "public" && ((parts[2] == "delivery-courier" && parts[4] == "events") || (parts[2] == "tables" && parts[4] == "menu-events"))
}

// Events transmite por Server-Sent Events los temas que cambian en el local de
// la sesión. Agrupa los avisos que llegan juntos (Coalesce) en un solo evento
// «change», envía un evento «ping» cada Heartbeat para que proxies y balanceadores
// no corten la conexión y el navegador detecte una conexión muerta, y la cierra tras MaxDuration o al apagar la API (Done);
// EventSource reconecta solo.
type Events struct {
	Bootstrap       func(http.ResponseWriter, *http.Request, requestscope.Scope)
	PublicBootstrap func(http.ResponseWriter, *http.Request, requestscope.Scope, []string)
	PublicRead      func(http.ResponseWriter, *http.Request, requestscope.Scope, string, any)
	Projector       *livestate.Projector
	Hub             *Hub
	Done            <-chan struct{}
	Coalesce        time.Duration
	Heartbeat       time.Duration
	MaxDuration     time.Duration
}

func (e Events) Serve(w http.ResponseWriter, r *http.Request) {
	s, ok := httpapi.Scope(w, r)
	if !ok {
		return
	}
	if s.OrganizationID == "" || s.LocationID == "" {
		httpapi.Fail(w, 403, "location_required", "Selecciona un local para continuar.")
		return
	}
	if e.Bootstrap != nil {
		e.Bootstrap(w, r, s)
		return
	}
	if strings.Contains(r.Header.Get("Accept"), "application/json") {
		httpapi.WriteJSON(w, 200, map[string]string{"transport": "sse"})
		return
	}
	e.ServeScoped(w, r, s, func(topic string) bool { return !strings.HasPrefix(topic, "courier.") }, nil)
}

// ServeScoped streams only topics authorized by the caller. check runs before
// publishing each coalesced change, allowing a revoked capability to terminate
// with no data or identifiers from another assignment.
func (e Events) ServeScoped(w http.ResponseWriter, r *http.Request, s requestscope.Scope, accepts func(string) bool, check func() bool, authorizedTopics ...string) {
	if e.PublicBootstrap != nil && len(authorizedTopics) > 0 {
		e.PublicBootstrap(w, r, s, authorizedTopics)
		return
	}
	if e.Hub == nil || !e.Hub.Ready() {
		// Sin escucha a PostgreSQL no hay avisos: el navegador sigue con su polling.
		httpapi.Fail(w, 503, "live_unavailable", "Las actualizaciones en vivo no están disponibles.")
		return
	}
	controller := http.NewResponseController(w)
	// El servidor fija un plazo de escritura por petición; este flujo no termina.
	_ = controller.SetWriteDeadline(time.Time{})
	topics, cancel := e.Hub.Subscribe(s.OrganizationID, s.LocationID)
	defer cancel()

	header := w.Header()
	header.Set("Content-Type", "text/event-stream")
	header.Set("Cache-Control", "no-cache, no-transform")
	header.Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	write := func(chunk string) bool {
		if _, err := fmt.Fprint(w, chunk); err != nil {
			return false
		}
		return controller.Flush() == nil
	}
	if !write("retry: 5000\n\nevent: ready\ndata: {}\n\n") {
		return
	}

	coalesce, heartbeat, maxDuration := e.Coalesce, e.Heartbeat, e.MaxDuration
	if coalesce <= 0 {
		coalesce = 250 * time.Millisecond
	}
	if heartbeat <= 0 {
		heartbeat = 25 * time.Second
	}
	if maxDuration <= 0 {
		maxDuration = 15 * time.Minute
	}
	ping := time.NewTicker(heartbeat)
	defer ping.Stop()
	expire := time.NewTimer(maxDuration)
	defer expire.Stop()
	pending := map[string]bool{}
	var flush <-chan time.Time
	for {
		select {
		case <-r.Context().Done():
			return
		case <-e.Done:
			return
		case <-expire.C:
			return
		case topic, open := <-topics:
			if !open {
				return
			}
			if accepts != nil && !accepts(topic) {
				continue
			}
			pending[topic] = true
			if flush == nil {
				flush = time.After(coalesce)
			}
		case <-flush:
			flush = nil
			if check != nil && !check() {
				write("event: expired\ndata: {}\n\n")
				return
			}
			names := make([]string, 0, len(pending))
			for topic := range pending {
				names = append(names, topic)
			}
			sort.Strings(names)
			pending = map[string]bool{}
			data, _ := json.Marshal(map[string][]string{"topics": names})
			if check != nil {
				data = []byte("{}")
			}
			if !write("event: change\ndata: " + string(data) + "\n\n") {
				return
			}
		case <-ping.C:
			// Evento con nombre, no comentario: el navegador lo ve y, si deja de
			// llegar, da la conexión por muerta y abre otra.
			if !write("event: ping\ndata: {}\n\n") {
				return
			}
		}
	}
}
