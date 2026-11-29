package database

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"

	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/idempotency"
)

func (t *transaction) ClaimOperation(ctx context.Context, in idempotency.Identity) (json.RawMessage, bool, error) {
	s := in.Scope
	// INSERT waits for an uncommitted contender; the following SELECT gets a
	// fresh READ COMMITTED snapshot of the winner and its saved result.
	tag, err := t.tx.Exec(ctx, `INSERT INTO operation_requests
	 (organization_id,location_id,user_id,operation,key_hash,request_hash)
	 VALUES ($1,NULLIF($2,'')::uuid,NULLIF($3,'')::uuid,$4,$5,$6) ON CONFLICT DO NOTHING`, s.OrganizationID, s.LocationID, s.UserID, in.Operation, in.KeyHash, in.RequestHash)
	if err != nil {
		return nil, false, err
	}
	if tag.RowsAffected() == 1 {
		return nil, false, nil
	}
	var hash string
	var result json.RawMessage
	err = t.tx.QueryRow(ctx, `SELECT request_hash,result FROM operation_requests
	 WHERE organization_id=$1 AND location_id IS NOT DISTINCT FROM NULLIF($2,'')::uuid
	 AND user_id IS NOT DISTINCT FROM NULLIF($3,'')::uuid AND operation=$4 AND key_hash=$5`, s.OrganizationID, s.LocationID, s.UserID, in.Operation, in.KeyHash).Scan(&hash, &result)
	if err != nil {
		return nil, false, err
	}
	if hash != in.RequestHash {
		slog.WarnContext(ctx, "operation_payload_conflict", "operation", in.Operation, "organization_id", s.OrganizationID, "location_id", s.LocationID)
		return nil, false, apperror.New(apperror.Conflict, "idempotency_payload_conflict", "Esta clave ya se utilizó con otros datos. Usa una clave nueva para una operación distinta.")
	}
	if len(result) == 0 {
		return nil, false, errors.New("operation result missing")
	}
	return result, true, nil
}
func (t *transaction) SaveOperation(ctx context.Context, in idempotency.Identity, result json.RawMessage) error {
	s := in.Scope
	tag, err := t.tx.Exec(ctx, `UPDATE operation_requests SET result=$6,completed_at=now()
	 WHERE organization_id=$1 AND location_id IS NOT DISTINCT FROM NULLIF($2,'')::uuid
	 AND user_id IS NOT DISTINCT FROM NULLIF($3,'')::uuid AND operation=$4 AND key_hash=$5 AND result IS NULL`, s.OrganizationID, s.LocationID, s.UserID, in.Operation, in.KeyHash, result)
	if err == nil && tag.RowsAffected() != 1 {
		return errors.New("operation claim lost")
	}
	return err
}
