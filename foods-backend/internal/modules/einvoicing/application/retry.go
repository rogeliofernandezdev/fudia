package application

import (
	"context"

	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/idempotency"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
)

// WithWork lets a manual retry keep its Idempotency-Key result in the same
// transaction that schedules the new attempt.
func (a *Documents) WithWork(work unitofwork.Manager) *Documents { a.work = work; return a }

// Retry sends again a document that failed for a temporary reason. A repeated
// request with the same key returns the original answer and never adds another
// retry budget; the current state is read with Get.
func (a *Documents) Retry(ctx context.Context, s scope, id string) (DocumentDetail, error) {
	if a.work == nil {
		return DocumentDetail{}, failure(apperror.Unavailable, "fiscal_documents_unavailable", "No pudimos reintentar el comprobante.")
	}
	tx, err := idempotency.Begin[DocumentDetail](ctx, a.work, s, "einvoicing.retry:"+id, struct{}{})
	if err != nil {
		return DocumentDetail{}, err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}
	command, err := a.repo.RetryDocument(tx.Context(), s, id)
	if err != nil {
		return DocumentDetail{}, failure(apperror.Unavailable, "fiscal_documents_unavailable", "No pudimos reintentar el comprobante.")
	}
	if command == 0 {
		return DocumentDetail{}, failure(apperror.Conflict, "fiscal_document_not_retryable", "Solo se reintentan comprobantes con error de envío.")
	}
	out, err := a.Get(tx.Context(), s, id)
	if err != nil {
		return DocumentDetail{}, err
	}
	if err = tx.CommitResult(ctx, out); err != nil {
		return DocumentDetail{}, failure(apperror.Unavailable, "fiscal_documents_unavailable", "No pudimos reintentar el comprobante.")
	}
	_ = a.audit.Record(ctx, s, "fiscal_document.retried", "fiscal_document", id)
	a.Dispatch(id)
	return out, nil
}
