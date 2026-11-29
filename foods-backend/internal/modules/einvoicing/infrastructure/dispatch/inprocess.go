// Package dispatch delivers stored documents to the worker. InProcess runs the
// send in a goroutine of the API process; the Cloud Tasks adapter replaces it
// in production, and the scheduled sweep recovers anything either one misses.
package dispatch

import (
	"context"
	"log/slog"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/observability"
)

type InProcess struct {
	process func(context.Context, string) error
}

func NewInProcess(process func(context.Context, string) error) InProcess {
	return InProcess{process: process}
}

func (d InProcess) Dispatch(documentID string) {
	go func() {
		ctx, end := observability.StartJob(context.Background(), "fiscal_document", documentID)
		ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
		defer cancel()
		err := d.process(ctx, documentID)
		end(err)
		if err != nil {
			slog.ErrorContext(ctx, "einvoicing_dispatch_failed", append([]any{"document_id", documentID}, observability.ErrorAttrs(err)...)...)
		}
	}()
}
