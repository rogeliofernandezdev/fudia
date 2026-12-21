package application

import (
	"context"
	"strings"
	"unicode/utf8"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

type SettlementRepository interface {
	Settlements(context.Context, requestscope.Scope, string, int, int) (domain.SettlementPage, error)
	Settlement(context.Context, requestscope.Scope, string, string) (domain.SettlementEntry, error)
	ConfirmSettlement(context.Context, requestscope.Scope, string, string, domain.SettlementConfirmation) (domain.SettlementEntry, error)
}

func (s *Service) WithSettlements(repo SettlementRepository) *Service {
	s.settlements = repo
	return s
}

func expectedSettlement(a domain.ExternalAmounts) *int64 {
	if a.RestaurantPayableMinor != nil {
		return a.RestaurantPayableMinor
	}
	if a.RestaurantCollectMinor == nil || a.RestaurantReceivableMinor == nil || a.CommissionMinor == nil || a.CommissionTaxMinor == nil {
		return nil
	}
	difference := *a.RestaurantCollectMinor - *a.RestaurantReceivableMinor
	if difference < 0 || difference != *a.CommissionMinor+*a.CommissionTaxMinor {
		return nil
	}
	return &difference
}

func (s *Service) Settlements(ctx context.Context, scope requestscope.Scope, id string, page, size int) (domain.SettlementPage, error) {
	if _, err := s.scopedConnection(ctx, scope, id); err != nil {
		return domain.SettlementPage{}, err
	}
	if page < 1 || page > 10000 || size < 1 || size > 100 {
		return domain.SettlementPage{}, apperror.New(apperror.Invalid, "invalid_page", "Revisa la paginación.")
	}
	out, err := s.settlements.Settlements(ctx, scope, id, page, size)
	if out.Items == nil {
		out.Items = []domain.SettlementEntry{}
	}
	for i := range out.Items {
		out.Items[i].EstimatedMinor = expectedSettlement(out.Items[i].Amounts)
	}
	return out, err
}

func (s *Service) ConfirmSettlement(ctx context.Context, scope requestscope.Scope, id, order string, in domain.SettlementConfirmation) (domain.SettlementEntry, error) {
	if _, err := s.scopedConnection(ctx, scope, id); err != nil {
		return domain.SettlementEntry{}, err
	}
	in.Reference = strings.TrimSpace(in.Reference)
	if !idPattern.MatchString(order) || !currencyCode.MatchString(in.Currency) || in.ConfirmedMinor == nil || !validMinor(in.ConfirmedMinor) ||
		in.AdjustmentMinor < -maxOrderMinor || in.AdjustmentMinor > maxOrderMinor || utf8.RuneCountInString(in.Reference) < 1 || utf8.RuneCountInString(in.Reference) > 120 {
		return domain.SettlementEntry{}, apperror.New(apperror.Invalid, "invalid_delivery_settlement", "Revisa el importe y la referencia de la liquidación.")
	}
	entry, err := s.settlements.Settlement(ctx, scope, id, order)
	if err != nil {
		return entry, externalOrderError(err)
	}
	expected := expectedSettlement(entry.Amounts)
	if in.Currency != entry.Amounts.Currency || expected != nil && *in.ConfirmedMinor != *expected+in.AdjustmentMinor {
		return entry, apperror.New(apperror.Conflict, "delivery_settlement_mismatch", "El importe debe coincidir con la liquidación y su ajuste.")
	}
	out, err := s.settlements.ConfirmSettlement(ctx, scope, id, order, in)
	out.EstimatedMinor = expectedSettlement(out.Amounts)
	return out, externalOrderError(err)
}
