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

	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/httpapi"
	"github.com/foods-platform/foods-backend/internal/platform/maintenance"
	"github.com/foods-platform/foods-backend/internal/platform/observability"
	"github.com/jackc/pgx/v5/pgxpool"
)

// registerOperationsRepair adds the explicit, audited requeue of exhausted
// outbox items. It shares FUDIA_OPERATIONS_KEY with the read-only routes,
// previews by default (dryRun=true) and never creates payments or fiscal
// numbers: fiscal documents keep their existing per-document retry.
func registerOperationsRepair(mux *http.ServeMux, db *pgxpool.Pool, key func() string) {
	repairs := maintenance.NewRepairs(db)
	mux.Handle("POST /internal/operations/reconciliation/requeue", operationsAuth(key, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
		defer cancel()
		var in maintenance.RequeueRequest
		decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10))
		decoder.DisallowUnknownFields()
		if err := decoder.Decode(&in); err != nil {
			httpapi.Fail(w, 400, "invalid_json", "El cuerpo de la solicitud no es válido.")
			return
		}
		if in.Operator == "" {
			in.Operator = strings.TrimSpace(r.Header.Get("X-Fudia-Operator"))
		}
		out, err := repairs.Requeue(ctx, in)
		var failure *apperror.Error
		if errors.As(err, &failure) {
			httpapi.Fail(w, 400, failure.Code, failure.Message)
			return
		}
		if err != nil {
			slog.ErrorContext(ctx, "operations_requeue_failed", observability.ErrorAttrs(err)...)
			httpapi.Fail(w, 503, "requeue_unavailable", "Reencolado no disponible.")
			return
		}
		slog.InfoContext(ctx, "operations_requeue", "kind", out.Kind, "dry_run", out.DryRun, "selected", len(out.Items), "requeued", out.Requeued, "operator", strings.ToLower(strings.TrimSpace(in.Operator)), "repair_id", out.RepairID)
		httpapi.WriteJSON(w, 200, out)
	})))
}

const retentionInterval = time.Hour

// runRetention purges terminal outbox rows and completed idempotency results
// hourly in bounded batches (see internal/platform/maintenance).
func runRetention(ctx context.Context, logger *slog.Logger, db *pgxpool.Pool) {
	retention := maintenance.NewRetention(db, maintenance.RetentionFromEnv(os.Getenv))
	policy := retention.Policy()
	logger.Info("retention_configured", "notice_days", int(policy.Notices.Hours()/24), "mail_days", int(policy.Mail.Hours()/24), "operation_days", int(policy.Operations.Hours()/24))
	ticker := time.NewTicker(retentionInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			passCtx, cancel := context.WithTimeout(ctx, 2*time.Minute)
			report, err := retention.Run(passCtx)
			cancel()
			if err != nil && ctx.Err() == nil {
				logger.Warn("retention_failed", observability.ErrorAttrs(err)...)
			}
			for target, deleted := range report {
				if deleted > 0 {
					logger.Info("retention_deleted", "target", target, "rows", deleted)
				}
			}
		}
	}
}
