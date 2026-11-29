// Package idempotency stores an operation result in its business transaction.
package idempotency

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log/slog"

	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/observability"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
)

type key struct{}

func WithKey(ctx context.Context, value string) context.Context {
	return context.WithValue(ctx, key{}, value)
}
func Key(ctx context.Context) string { value, _ := ctx.Value(key{}).(string); return value }
func WithFallback(ctx context.Context, value string) context.Context {
	if Key(ctx) == "" {
		return WithKey(ctx, value)
	}
	return ctx
}
func ValidKey(value string) bool {
	if len(value) < 1 || len(value) > 160 {
		return false
	}
	for _, c := range value {
		if c < 33 || c > 126 {
			return false
		}
	}
	return true
}

type Identity struct {
	Scope                           requestscope.Scope
	Operation, KeyHash, RequestHash string
}

// Store must participate in the transaction returned by Manager.Begin.
type Store interface {
	ClaimOperation(context.Context, Identity) (json.RawMessage, bool, error)
	SaveOperation(context.Context, Identity, json.RawMessage) error
}

type Attempt[T any] struct {
	unitofwork.Transaction
	Replay   bool
	Result   T
	identity Identity
	store    Store
}

// Begin leaves requests without a key compatible with existing clients. A key
// is scoped to actor, company, location and operation, never just to an order.
func Begin[T any](ctx context.Context, work unitofwork.Manager, s requestscope.Scope, operation string, input any) (*Attempt[T], error) {
	value := Key(ctx)
	var identity Identity
	if value != "" {
		if !ValidKey(value) {
			return nil, apperror.New(apperror.Invalid, "invalid_idempotency_key", "Usa una clave de operación de 1 a 160 caracteres ASCII sin espacios.")
		}
		data, err := json.Marshal(input)
		if err != nil {
			return nil, unavailable(err)
		}
		digest, requestDigest := sha256.Sum256([]byte(value)), sha256.Sum256(data)
		identity = Identity{Scope: s, Operation: operation, KeyHash: hex.EncodeToString(digest[:]), RequestHash: hex.EncodeToString(requestDigest[:])}
	}
	tx, err := work.Begin(ctx, unitofwork.Options{})
	if err != nil {
		return nil, unavailable(err)
	}
	out := &Attempt[T]{Transaction: tx, identity: identity}
	if value == "" {
		return out, nil
	}
	store, ok := tx.(Store)
	if !ok {
		_ = tx.Rollback(ctx)
		return nil, unavailable(errors.New("transaction does not support idempotency"))
	}
	out.store = store
	data, replay, err := store.ClaimOperation(tx.Context(), identity)
	if err != nil {
		_ = tx.Rollback(ctx)
		var known *apperror.Error
		if errors.As(err, &known) {
			return nil, err
		}
		return nil, unavailable(err)
	}
	if replay {
		if err = json.Unmarshal(data, &out.Result); err != nil {
			_ = tx.Rollback(ctx)
			return nil, unavailable(err)
		}
		out.Replay = true
		slog.InfoContext(ctx, "operation_replayed", "operation", operation, "organization_id", s.OrganizationID, "location_id", s.LocationID, "correlation_id", observability.From(ctx).CorrelationID)
	}
	return out, nil
}

// CommitResult stores the result before confirming the business effects. A
// dropped response can be recovered without repeating stock or money movements.
func (a *Attempt[T]) CommitResult(ctx context.Context, result T) error {
	if a.Replay {
		return errors.New("cannot commit a replay")
	}
	if a.store != nil {
		data, err := json.Marshal(result)
		if err != nil {
			return unavailable(err)
		}
		if err = a.store.SaveOperation(a.Context(), a.identity, data); err != nil {
			return unavailable(err)
		}
	}
	return a.Transaction.Commit(ctx)
}
func unavailable(err error) error {
	return apperror.Wrap(apperror.Unavailable, "operation_unavailable", "No pudimos confirmar la operación. Reintenta con la misma clave.", err)
}

// Commit cannot accidentally confirm a claim without its business result.
func (a *Attempt[T]) Commit(ctx context.Context) error {
	if a.store != nil {
		return errors.New("use CommitResult for an idempotent operation")
	}
	return a.Transaction.Commit(ctx)
}

// Digest is a canonical JSON fingerprint; it stores no business payload.
func Digest(input any) (string, error) {
	data, err := json.Marshal(input)
	if err != nil {
		return "", err
	}
	digest := sha256.Sum256(data)
	return hex.EncodeToString(digest[:]), nil
}

// CheckPayload strengthens an existing business-owned request journal. Its
// fingerprint commits in the same transaction as that journal and its effects.
func CheckPayload(ctx context.Context, tx unitofwork.Transaction, s requestscope.Scope, operation, requestKey string, input any) error {
	if requestKey == "" {
		return nil
	}
	store, ok := tx.(Store)
	if !ok {
		return unavailable(errors.New("transaction does not support request fingerprints"))
	}
	hash, err := Digest(input)
	if err != nil {
		return unavailable(err)
	}
	digest := sha256.Sum256([]byte(requestKey))
	identity := Identity{Scope: s, Operation: operation, KeyHash: hex.EncodeToString(digest[:]), RequestHash: hash}
	_, replay, err := store.ClaimOperation(tx.Context(), identity)
	if err != nil {
		return err
	}
	if !replay {
		return store.SaveOperation(tx.Context(), identity, json.RawMessage("{}"))
	}
	return nil
}
