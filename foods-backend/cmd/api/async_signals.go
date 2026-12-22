package main

import (
	"context"
	"encoding/json"
	"errors"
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

var webChatLiveTopics = map[string]bool{
	"orders":       true,
	"kitchen":      true,
	"delivery":     true,
	"catalog":      true,
	"availability": true,
	"inventory":    true,
}

// filterWebChatSignals prevents admin-only read registrations (initial:*) and
// unrelated back-office topics (pay, notices, cash, salon, etc.) from waking
// Concierge's web-chat SSE bridge.
func filterWebChatSignals(next asyncsignals.Sender) asyncsignals.Sender {
	return asyncsignals.SenderFunc(func(ctx context.Context, signals []asyncsignals.Signal) error {
		matched := make([]asyncsignals.Signal, 0, len(signals))
		for _, signal := range signals {
			var payload struct {
				Topic string `json:"topic"`
			}
			if json.Unmarshal(signal.Payload, &payload) == nil && webChatLiveTopics[payload.Topic] {
				matched = append(matched, signal)
			}
		}
		if len(matched) == 0 {
			return nil
		}
		return next.Send(ctx, matched)
	})
}

func configureAsyncSignals(ctx context.Context, db *pgxpool.Pool, localDelivery localDeliveryProcessor) (*asyncsignals.Dispatcher, error) {
	d := &asyncsignals.Dispatcher{DB: db, Senders: map[string]asyncsignals.Sender{}}
	if localWarigooBasePathFromEnv() != "" && localDelivery != nil {
		registerLocalDeliverySenders(d.Senders, localDelivery)
	} else if queue, target, identity := deliveryCatalogTasksConfig(); queue != "" {
		tasks, err := asyncsignals.NewTasks(ctx, queue, target, identity)
		if err != nil {
			return nil, err
		}
		tasks.Path = "/internal/tasks/delivery-catalog"
		tasks.IncludeSignals = true
		d.Senders["delivery_catalog"] = tasks
		stockTasks := *tasks
		stockTasks.Path = "/internal/tasks/delivery-stock"
		d.Senders["delivery_stock"] = asyncsignals.SenderFunc(func(ctx context.Context, signals []asyncsignals.Signal) error {
			var errs []error
			for _, signal := range signals {
				if err := stockTasks.Enqueue(ctx, signal.Payload); err != nil {
					errs = append(errs, err)
				}
			}
			return errors.Join(errs...)
		})
		orderStatusTasks := *tasks
		orderStatusTasks.Path = "/internal/tasks/delivery-order-status"
		d.Senders["delivery_order_status"] = asyncsignals.SenderFunc(func(ctx context.Context, signals []asyncsignals.Signal) error {
			var errs []error
			for _, signal := range signals {
				if err := orderStatusTasks.Enqueue(ctx, signal.Payload); err != nil {
					errs = append(errs, err)
				}
			}
			return errors.Join(errs...)
		})
		priceTasks := *tasks
		priceTasks.Path = "/internal/tasks/delivery-price"
		d.Senders["delivery_price"] = asyncsignals.SenderFunc(func(ctx context.Context, signals []asyncsignals.Signal) error {
			var errs []error
			for _, signal := range signals {
				if err := priceTasks.Enqueue(ctx, signal.Payload); err != nil {
					errs = append(errs, err)
				}
			}
			return errors.Join(errs...)
		})
	}
	conciergeQueue := os.Getenv("CONCIERGE_CLOUD_TASKS_QUEUE")
	conciergeTarget := os.Getenv("CONCIERGE_CLOUD_TASKS_TARGET")
	identity := os.Getenv("CONCIERGE_CLOUD_TASKS_IDENTITY")
	// Keep Concierge tasks on CONCIERGE_CLOUD_TASKS_QUEUE so chat delivery
	// failures can never starve admin/kitchen Firestore projections on LIVE_TASKS_QUEUE.
	if conciergeQueue != "" {
		tasks, err := asyncsignals.NewTasks(ctx, conciergeQueue, conciergeTarget, identity)
		if err != nil {
			return nil, err
		}
		d.Senders["concierge"] = tasks
	}
	if os.Getenv("LIVE_TRANSPORT") == "firestore" {
		liveQueue := os.Getenv("LIVE_TASKS_QUEUE")
		if liveQueue == "" {
			liveQueue = conciergeQueue
		}
		if liveQueue != "" {
			liveTasks, err := asyncsignals.NewTasks(ctx, liveQueue, os.Getenv("LIVE_TASKS_TARGET"), identity)
			if err != nil {
				return nil, err
			}
			liveTasks.Path = "/internal/live/publish"
			liveTasks.IncludeSignals = true
			liveTasks.PriorityTopics = []string{"notices"}
			if conciergeQueue != "" && conciergeTarget != "" {
				webTasks, err := asyncsignals.NewTasks(ctx, conciergeQueue, conciergeTarget, identity)
				if err != nil {
					return nil, err
				}
				webTasks.Path = "/internal/tasks/web-live"
				webTasks.IncludeSignals = true
				d.Senders["firestore"] = asyncsignals.Fanout{liveTasks, filterWebChatSignals(webTasks)}
			} else {
				d.Senders["firestore"] = liveTasks
			}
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
