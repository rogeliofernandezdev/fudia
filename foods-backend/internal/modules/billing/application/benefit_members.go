package application

import (
	"context"
	"strings"

	"github.com/foods-platform/foods-backend/internal/modules/billing/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/idempotency"
)

func (a *Benefits) Members(ctx context.Context, s scope, groupID string, changes []domain.BenefitMemberChange) (map[string]int, error) {
	if err := a.permit(ctx, s, "benefits.associate"); err != nil {
		return nil, err
	}
	normalized, err := domain.NormalizeBenefitMemberChanges(groupID, changes)
	if err != nil {
		return nil, paymentFailure(apperror.Invalid, "invalid_benefit_members", err.Error())
	}
	groupID = strings.ToLower(groupID)
	input := struct {
		GroupID string
		Changes []domain.BenefitMemberChange
	}{groupID, normalized}
	tx, err := idempotency.Begin[map[string]int](ctx, a.work, s, "benefits.members:"+groupID, input)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}
	updated, err := a.repo.SaveMembers(tx.Context(), s, groupID, normalized)
	if err != nil {
		return nil, err
	}
	out := map[string]int{"updated": updated}
	return out, tx.CommitResult(ctx, out)
}
