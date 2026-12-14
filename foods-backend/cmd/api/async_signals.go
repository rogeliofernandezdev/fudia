package main

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/felixge/httpsnoop"
	"github.com/foods-platform/foods-backend/internal/platform/asyncsignals"
	"github.com/foods-platform/foods-backend/internal/platform/observability"
	"github.com/jackc/pgx/v5/pgxpool"
)

func configureAsyncSignals(ctx context.Context, db *pgxpool.Pool) (*asyncsignals.Dispatcher, error) {
	d := &asyncsignals.Dispatcher{DB: db, Senders: map[string]asyncsignals.Sender{}}
	if queue := os.Getenv("CONCIERGE_CLOUD_TASKS_QUEUE"); queue != "" {
		if os.Getenv("LIVE_TRANSPORT") == "firestore" {
			queue = os.Getenv("LIVE_TASKS_QUEUE")
		}
		tasks, err := asyncsignals.NewTasks(ctx, queue, os.Getenv("CONCIERGE_CLOUD_TASKS_TARGET"), os.Getenv("CONCIERGE_CLOUD_TASKS_IDENTITY"))
		if err != nil {
			return nil, err
		}
		d.Senders["concierge"] = tasks
		if os.Getenv("LIVE_TRANSPORT") == "firestore" {
			liveTasks, err := asyncsignals.NewTasks(ctx, queue, os.Getenv("LIVE_TASKS_TARGET"), os.Getenv("CONCIERGE_CLOUD_TASKS_IDENTITY"))
			if err != nil {
				return nil, err
			}
			liveTasks.Path = "/internal/live/publish"
			liveTasks.IncludeSignals = true
			liveTasks.PriorityTopics = []string{"notices"}
			webTasks, err := asyncsignals.NewTasks(ctx, queue, os.Getenv("CONCIERGE_CLOUD_TASKS_TARGET"), os.Getenv("CONCIERGE_CLOUD_TASKS_IDENTITY"))
			if err != nil {
				return nil, err
			}
			webTasks.Path = "/internal/tasks/web-live"
			webTasks.IncludeSignals = true
			d.Senders["firestore"] = asyncsignals.Fanout{liveTasks, webTasks}
		}
	}
	return d, nil
}

func dispatchSignals(next http.Handler, dispatcher *asyncsignals.Dispatcher, logger *slog.Logger) http.Handler {
	if len(dispatcher.Senders) == 0 {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		metrics := httpsnoop.CaptureMetrics(next, w, r)
		// Internal consumer acknowledgements must never enqueue another relay.
		if metrics.Code < 200 || metrics.Code >= 300 || r.Method == http.MethodGet || r.Method == http.MethodHead ||
			strings.HasSuffix(r.URL.Path, "/dispatched") {
			return
		}
		ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 3*time.Second)
		defer cancel()
		if err := dispatcher.Dispatch(ctx); err != nil {
			logger.WarnContext(ctx, "async_signal_dispatch_failed", observability.ErrorAttrs(err)...)
		}
	})
}
