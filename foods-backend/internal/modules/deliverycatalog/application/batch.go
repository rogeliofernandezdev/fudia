package application

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	menu "github.com/foods-platform/foods-backend/internal/modules/menu/contracts"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

const maxBatchPublications = 200
const candidatePageSize = 10

type BatchCatalog interface {
	PublicMenuByIDs(context.Context, requestscope.Scope, []string) ([]menu.PublicMenuItem, error)
}

type BatchRepository interface {
	PutPublications(context.Context, requestscope.Scope, string, []domain.Publication) ([]domain.Publication, error)
}

type CandidatePageRepository interface {
	CandidatePageRows(context.Context, requestscope.Scope, domain.CandidateFilter, int) ([]domain.CandidateProductRow, bool, error)
}

func validateProductEligibility(name, description string, isCombo, hasModifiers bool) (string, string, bool) {
	if isCombo || hasModifiers {
		return "delivery_product_options_unsupported", "Combos y platos con opciones aún no están disponibles.", false
	}
	trimmedName := strings.TrimSpace(name)
	if trimmedName == "" || utf8.RuneCountInString(trimmedName) > 120 || utf8.RuneCountInString(description) > 500 {
		return "delivery_product_text_length", "Revisa la longitud del nombre y la descripción del plato.", false
	}
	return "", "", true
}

func validateProductPrice(rawPrice string, config domain.ProviderConfig) (string, string, string, bool) {
	normalized, ok := normalizeDeliveryPrice(strings.TrimSpace(rawPrice), config.PriceStepCents)
	if !ok {
		return "", "invalid_delivery_price_step",
			fmt.Sprintf("El precio para %s debe ser múltiplo de %.2f.", config.Name, float64(config.PriceStepCents)/100),
			false
	}
	return normalized, "", "", true
}

func (s *Service) CandidatePage(ctx context.Context, scope requestscope.Scope, filter domain.CandidateFilter) (domain.CandidatePage, error) {
	filter.Search = strings.TrimSpace(filter.Search)
	filter.CategoryID = strings.ToLower(strings.TrimSpace(filter.CategoryID))
	if filter.Page < 1 || filter.Page > 100000 || len(filter.ConnectionIDs) == 0 || len(filter.ConnectionIDs) > 100 ||
		utf8.RuneCountInString(filter.Search) > 200 || (filter.CategoryID != "" && filter.CategoryID != "uncategorized" && !idPattern.MatchString(filter.CategoryID)) ||
		(filter.Status != "all" && filter.Status != "unpublished" && filter.Status != "published") {
		return domain.CandidatePage{}, apperror.New(apperror.Invalid, "invalid_delivery_filters", "Revisa los filtros y las empresas de delivery seleccionadas.")
	}
	seen := make(map[string]bool, len(filter.ConnectionIDs))
	for _, id := range filter.ConnectionIDs {
		if !idPattern.MatchString(id) || seen[strings.ToLower(id)] {
			return domain.CandidatePage{}, apperror.New(apperror.Invalid, "invalid_delivery_connection", "Selecciona conexiones válidas de delivery.")
		}
		seen[strings.ToLower(id)] = true
	}
	repo, ok := s.repo.(CandidatePageRepository)
	if !ok {
		return domain.CandidatePage{}, disabled()
	}
	rows, hasMore, err := repo.CandidatePageRows(ctx, scope, filter, candidatePageSize)
	if errors.Is(err, domain.ErrNotFound) {
		return domain.CandidatePage{}, apperror.New(apperror.NotFound, "delivery_connection_not_found", "Selecciona empresas de delivery activas de este local.")
	}
	if err != nil {
		return domain.CandidatePage{}, err
	}
	result := domain.CandidatePage{Items: make([]domain.CandidateProduct, 0, len(rows)), Page: filter.Page, HasMore: hasMore}
	for _, row := range rows {
		item := domain.CandidateProduct{ProductID: row.ProductID, Name: strings.TrimSpace(row.Name), CategoryName: row.CategoryName, Price: row.Price,
			Destinations: make([]domain.CandidateDestination, 0, len(row.Destinations))}
		_, reason, eligible := validateProductEligibility(row.Name, row.Description, row.IsCombo, row.HasModifiers)
		for _, destination := range row.Destinations {
			item.Destinations = append(item.Destinations, domain.CandidateDestination{
				ConnectionID:    destination.ConnectionID,
				Eligible:        eligible,
				Reason:          reason,
				Status:          destination.Status,
				PublicationID:   destination.PublicationID,
				AppPrice:        destination.AppPrice,
				PendingAppPrice: destination.PendingAppPrice,
				PriceSyncStatus: destination.PriceSyncStatus,
			})
		}
		result.Items = append(result.Items, item)
	}
	return result, nil
}

func (s *Service) PublishBatch(ctx context.Context, scope requestscope.Scope, connectionID string, rawItems []domain.BatchPublishItem) (domain.BatchPublishResult, error) {
	if !idPattern.MatchString(connectionID) || len(rawItems) == 0 || len(rawItems) > maxBatchPublications {
		return domain.BatchPublishResult{}, apperror.New(apperror.Invalid, "invalid_delivery_publication", "Selecciona entre 1 y 200 platos válidos para publicar.")
	}
	seen := make(map[string]struct{}, len(rawItems))
	requests := make([]domain.BatchPublishItem, 0, len(rawItems))
	productIDs := make([]string, 0, len(rawItems))
	for _, entry := range rawItems {
		id := strings.TrimSpace(entry.ProductID)
		if !idPattern.MatchString(id) {
			return domain.BatchPublishResult{}, apperror.New(apperror.Invalid, "invalid_delivery_publication", "Selecciona platos válidos para publicar.")
		}
		if _, exists := seen[id]; exists {
			continue
		}
		seen[id] = struct{}{}
		requests = append(requests, domain.BatchPublishItem{ProductID: id, AppPrice: strings.TrimSpace(entry.AppPrice)})
		productIDs = append(productIDs, id)
	}
	repo, ok := s.repo.(BatchRepository)
	if !ok {
		return domain.BatchPublishResult{}, disabled()
	}
	link, err := s.repo.Connection(ctx, scope, connectionID)
	if errors.Is(err, domain.ErrNotFound) {
		return domain.BatchPublishResult{}, apperror.New(apperror.NotFound, "delivery_connection_not_found", "Conecta primero el local con el proveedor.")
	}
	if err != nil {
		return domain.BatchPublishResult{}, err
	}
	if !link.Active {
		return domain.BatchPublishResult{}, apperror.New(apperror.Conflict, "delivery_connection_paused", "Activa la conexión antes de publicar.")
	}
	config, auth, err := s.activeProvider(ctx, link.Provider)
	if err != nil {
		return domain.BatchPublishResult{}, err
	}
	var menuItems []menu.PublicMenuItem
	if batchCatalog, ok := s.catalog.(BatchCatalog); ok {
		menuItems, err = batchCatalog.PublicMenuByIDs(ctx, scope, productIDs)
		if err != nil {
			return domain.BatchPublishResult{}, err
		}
	} else {
		for _, id := range productIDs {
			found, err := s.catalog.PublicMenu(ctx, scope, "", id)
			if err != nil {
				return domain.BatchPublishResult{}, err
			}
			menuItems = append(menuItems, found...)
		}
	}
	byID := make(map[string]menu.PublicMenuItem, len(menuItems))
	for _, item := range menuItems {
		byID[item.ProductID] = item
	}
	valid := make([]domain.Publication, 0, len(requests))
	skipped := []domain.BatchPublishFailure{}
	for _, entry := range requests {
		id := entry.ProductID
		item, exists := byID[id]
		if !exists {
			skipped = append(skipped, domain.BatchPublishFailure{
				ProductID: id, Code: "delivery_product_not_found",
				Message: "El plato no está habilitado en el catálogo del local.",
			})
			continue
		}
		if code, message, ok := validateProductEligibility(item.Name, item.Description, item.IsCombo, item.HasModifiers); !ok {
			skipped = append(skipped, domain.BatchPublishFailure{ProductID: id, Code: code, Message: message})
			continue
		}
		rawPrice := entry.AppPrice
		if rawPrice == "" {
			rawPrice = item.Price
		}
		price, code, message, ok := validateProductPrice(rawPrice, config)
		if !ok {
			skipped = append(skipped, domain.BatchPublishFailure{ProductID: id, Code: code, Message: message})
			continue
		}
		valid = append(valid, domain.Publication{
			ConnectionID: link.ID,
			ProductID:    id,
			AppPrice:     price,
			Name:         strings.TrimSpace(item.Name),
			Description:  item.Description,
			IsAvailable:  item.Status == "available" || item.Status == "low",
		})
	}
	if len(valid) == 0 {
		return domain.BatchPublishResult{Publications: []domain.Publication{}, Skipped: skipped}, nil
	}
	publications, err := repo.PutPublications(ctx, scope, link.ID, valid)
	if err != nil {
		return domain.BatchPublishResult{}, err
	}
	if !s.queued {
		// Entorno local sin Cloud Tasks: la E/S remota ocurre fuera de la transacción de escritura.
		for i, pub := range publications {
			if pub.Status != domain.Pending {
				continue
			}
			if err := s.send(ctx, pub, config, auth); err == nil {
				if updated, readErr := s.repo.Publication(ctx, pub.ID); readErr == nil {
					publications[i] = updated
				}
			}
		}
	}
	return domain.BatchPublishResult{Publications: publications, Skipped: skipped}, nil
}
