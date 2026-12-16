package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/asyncsignals"
	shared "github.com/foods-platform/foods-backend/internal/platform/httpapi"
	"github.com/foods-platform/foods-backend/internal/platform/livestate"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/api/idtoken"
)

type liveData struct {
	registry     *livestate.Registry
	firebase     *livestate.Firebase
	projector    *livestate.Projector
	signals      *asyncsignals.Dispatcher
	reservations reservationSweeper
	maintain     func(context.Context) error
	housekeep    func(context.Context) error
}

func (l *liveData) publicRead(w http.ResponseWriter, r *http.Request, s requestscope.Scope, topic string, body any) {
	out := httptest.NewRecorder()
	shared.WriteJSON(out, 200, body)
	if s.OrganizationID != "" && s.LocationID != "" {
		ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
		model, err := l.registry.RegisterCourier(ctx, s, r.URL.RequestURI(), topic, out.Body.Bytes())
		if err == nil {
			w.Header().Set("X-Fudia-Live-UID", model.UID)
			w.Header().Set("X-Fudia-Live-Source", model.ID)
			w.Header().Set("X-Fudia-Live-Version", fmt.Sprint(model.Version))
			if l.signals != nil {
				_ = l.signals.Dispatch(ctx)
			}
		}
		cancel()
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(200)
	_, _ = w.Write(out.Body.Bytes())
}

func (l *liveData) publicBootstrap(w http.ResponseWriter, r *http.Request, s requestscope.Scope, topics []string) {
	if !strings.Contains(r.Header.Get("Accept"), "application/json") || !strings.HasPrefix(r.URL.Path, "/v1/public/delivery-courier/") {
		shared.Fail(w, 503, "live_transport_changed", "Actualiza la aplicación para recibir cambios en vivo.")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	source := strings.TrimSuffix(r.URL.Path, "/events")
	uid := livestate.CourierUID(s, source)
	ids := strings.Split(r.Header.Get("X-Fudia-Live-Sources"), ",")
	if len(ids) > 100 {
		shared.Fail(w, 400, "too_many_live_sources", "Demasiadas fuentes en vivo.")
		return
	}
	renewal, err := l.registry.Renew(ctx, uid, ids)
	if err != nil {
		shared.Fail(w, 503, "live_unavailable", "No pudimos renovar los datos en vivo.")
		return
	}
	data, err := l.firebase.Bootstrap(ctx, uid, map[string]string{"organization": s.OrganizationID, "location": s.LocationID, "user": uid})
	if err != nil {
		shared.Fail(w, 503, "live_unavailable", "No pudimos preparar los datos en vivo.")
		return
	}
	l.finishBootstrap(ctx, w, data, renewal)
}

func configureLiveData(ctx context.Context, db *pgxpool.Pool) (*liveData, error) {
	transport := os.Getenv("LIVE_TRANSPORT")
	if transport == "" || transport == "disabled" {
		return nil, nil
	}
	if transport != "firestore" {
		return nil, errors.New("LIVE_TRANSPORT only supports firestore or disabled")
	}
	firebase, err := livestate.NewFirebase(ctx, os.Getenv("FIREBASE_PROJECT_ID"), os.Getenv("FIREBASE_SERVICE_ACCOUNT"), os.Getenv("FIREBASE_WEB_API_KEY"))
	if err != nil {
		return nil, err
	}
	registry := &livestate.Registry{DB: db}
	return &liveData{registry: registry, firebase: firebase, projector: &livestate.Projector{Registry: registry, Firebase: firebase}}, nil
}

func (l *liveData) bootstrap(w http.ResponseWriter, r *http.Request, s requestscope.Scope) {
	if !strings.Contains(r.Header.Get("Accept"), "application/json") {
		shared.Fail(w, 503, "live_transport_changed", "Actualiza la aplicación para recibir los cambios en vivo.")
		return
	}
	a := livestate.AdmissionFrom(r.Context())
	if a == nil || len(a.SessionHash) != 32 || a.Scope != s {
		shared.Fail(w, 401, "unauthenticated", "Inicia sesión para continuar.")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	uid := livestate.UID(a.SessionHash, s)
	ids := strings.Split(r.Header.Get("X-Fudia-Live-Sources"), ",")
	if len(ids) > 100 {
		shared.Fail(w, 400, "too_many_live_sources", "Demasiadas fuentes en vivo.")
		return
	}
	renewal, err := l.registry.Renew(ctx, uid, ids)
	if err != nil {
		shared.Fail(w, 503, "live_unavailable", "No pudimos renovar los datos en vivo.")
		return
	}
	data, err := l.firebase.Bootstrap(ctx, uid, map[string]string{"organization": s.OrganizationID, "location": s.LocationID, "user": s.UserID})
	if err != nil {
		shared.Fail(w, 503, "live_unavailable", "Los datos en vivo no están disponibles.")
		return
	}
	l.finishBootstrap(ctx, w, data, renewal)
}

func (l *liveData) finishBootstrap(ctx context.Context, w http.ResponseWriter, data map[string]any, renewal livestate.Renewal) {
	if len(renewal.Missing) > 0 {
		data["missingSourceIds"] = renewal.Missing
	}
	w.Header().Set("Cache-Control", "no-store")
	shared.WriteJSON(w, 200, data)
	if renewal.Queued && l.signals != nil {
		dispatchCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
		defer cancel()
		_ = l.signals.Dispatch(dispatchCtx)
	}
}

func registerLiveTasks(mux *http.ServeMux, l *liveData, signals *asyncsignals.Dispatcher) error {
	if l == nil {
		return nil
	}
	l.signals = signals
	target, identity := os.Getenv("LIVE_TASKS_TARGET"), os.Getenv("CONCIERGE_CLOUD_TASKS_IDENTITY")
	if target == "" || identity == "" {
		return errors.New("live tasks identity/target required")
	}
	validator, err := idtoken.NewValidator(context.Background())
	if err != nil {
		return err
	}
	continuation, err := asyncsignals.NewTasks(context.Background(), os.Getenv("LIVE_TASKS_QUEUE"), target, identity)
	if err != nil {
		return err
	}
	continuation.Path = "/internal/live/publish"
	l.projector.Continue = func(ctx context.Context, signals []asyncsignals.Signal, cursor string) error {
		return continuation.Enqueue(ctx, map[string]any{"signals": signals, "cursor": cursor})
	}
	l.projector.Defer = func(ctx context.Context, id string, at time.Time) error {
		payload := json.RawMessage(fmt.Sprintf(`{"initial":%q}`, id))
		return continuation.EnqueueAt(ctx, map[string]any{"signals": []asyncsignals.Signal{{Payload: payload}}}, fmt.Sprintf("%s:%d", id, at.UnixNano()), at)
	}
	deadlineTasks, err := asyncsignals.NewTasks(context.Background(), os.Getenv("LIVE_TASKS_QUEUE"), target, identity)
	if err != nil {
		return err
	}
	deadlineTasks.Path = "/internal/live/reservation-tick"
	deadlines := &reservationDeadlines{db: l.registry.DB, tasks: deadlineTasks, service: l.reservations}
	signals.Senders["reservations"] = asyncsignals.SenderFunc(func(ctx context.Context, _ []asyncsignals.Signal) error { return deadlines.dispatch(ctx) })
	auth := func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			ctx, cancel := context.WithTimeout(r.Context(), 240*time.Second)
			defer cancel()
			token := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
			claims, err := validator.Validate(ctx, token, target)
			if err != nil || claims.Claims["email"] != identity || claims.Claims["email_verified"] != true {
				shared.Fail(w, 401, "unauthenticated", "Identidad de tarea inválida.")
				return
			}
			next(w, r.WithContext(ctx))
		}
	}
	mux.HandleFunc("POST /internal/live/publish", auth(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Signals []asyncsignals.Signal `json:"signals"`
			Cursor  string                `json:"cursor"`
		}
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 262144)).Decode(&body) != nil || len(body.Signals) > 100 {
			shared.Fail(w, 400, "invalid_live_task", "La tarea no es válida.")
			return
		}
		if err := l.projector.PublishPage(r.Context(), body.Signals, body.Cursor); err != nil {
			shared.Fail(w, 503, "live_publish_unavailable", "La publicación requiere otro intento.")
			return
		}
		w.WriteHeader(204)
	}))
	mux.HandleFunc("POST /internal/live/reconcile", auth(func(w http.ResponseWriter, r *http.Request) {
		if err := l.registry.RequeueStalled(r.Context()); err != nil {
			shared.Fail(w, 503, "live_projection_repair_unavailable", "La recuperación de datos en vivo requiere otro intento.")
			return
		}
		if err := deadlines.dispatch(r.Context()); err != nil {
			shared.Fail(w, 503, "reservation_schedule_unavailable", "La programación requiere otro intento.")
			return
		}
		if l.maintain != nil {
			if err := l.maintain(r.Context()); err != nil {
				shared.Fail(w, 503, "maintenance_unavailable", "El mantenimiento requiere otro intento.")
				return
			}
		}
		if err := signals.Dispatch(r.Context()); err != nil {
			shared.Fail(w, 503, "live_reconcile_unavailable", "La sincronización requiere otro intento.")
			return
		}
		w.WriteHeader(204)
	}))
	mux.HandleFunc("POST /internal/live/reservation-tick", auth(func(w http.ResponseWriter, r *http.Request) {
		var in reservationTick
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&in) != nil || in.ID == "" || in.Revision <= 0 {
			shared.Fail(w, 400, "invalid_reservation_task", "La tarea no es válida.")
			return
		}
		if err := deadlines.tick(r.Context(), in); err != nil {
			shared.Fail(w, 503, "reservation_tick_unavailable", "La tarea requiere otro intento.")
			return
		}
		w.WriteHeader(204)
	}))
	mux.HandleFunc("POST /internal/live/housekeeping", auth(func(w http.ResponseWriter, r *http.Request) {
		if l.housekeep != nil {
			if err := l.housekeep(r.Context()); err != nil {
				shared.Fail(w, 503, "housekeeping_unavailable", "La limpieza requiere otro intento.")
				return
			}
		}
		w.WriteHeader(204)
	}))
	return nil
}
