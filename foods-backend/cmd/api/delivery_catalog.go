package main

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"os"
	"strings"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/application"
	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/infrastructure/postgres"
	cataloghttp "github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/transport/http"
	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/transport/pedidosya"
	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/transport/providerhttp"
	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/transport/rappi"
	noticecontracts "github.com/foods-platform/foods-backend/internal/modules/notifications/contracts"
	orderscontracts "github.com/foods-platform/foods-backend/internal/modules/orders/contracts"
	"github.com/foods-platform/foods-backend/internal/platform/asyncsignals"
	"github.com/foods-platform/foods-backend/internal/platform/secretbox"
	"github.com/jackc/pgx/v5/pgxpool"
)

func localWarigooBasePathFromEnv() string {
	if os.Getenv("K_SERVICE") != "" || os.Getenv("K_REVISION") != "" {
		return ""
	}
	return domain.LocalWarigooBasePath(os.Getenv("DELIVERY_CATALOG_WARIGOO_LOCAL_BASE_PATH"))
}

func deliveryCatalogTasksConfig() (queue, target, identity string) {
	target = strings.TrimRight(strings.TrimSpace(os.Getenv("DELIVERY_CATALOG_TASKS_TARGET")), "/")
	if target == "" {
		target = strings.TrimRight(strings.TrimSpace(os.Getenv("LIVE_TASKS_TARGET")), "/")
	}
	return strings.TrimSpace(os.Getenv("DELIVERY_CATALOG_TASKS_QUEUE")), target,
		strings.TrimSpace(os.Getenv("CONCIERGE_CLOUD_TASKS_IDENTITY"))
}

func newDeliveryCatalog(db *pgxpool.Pool, catalog application.Catalog, orders orderscontracts.ExternalPickupWriter, notices noticecontracts.Publisher) (*cataloghttp.Handler, *application.Service) {
	keys, err := secretbox.FromEnv("FUDIA_DELIVERY_CATALOG")
	if err != nil && !errors.Is(err, secretbox.ErrNotConfigured) {
		slog.Warn("delivery catalog credential storage unavailable", "error", err)
	}
	queue, target, identity := deliveryCatalogTasksConfig()
	if queue == "" {
		target, identity = "", ""
	}
	repo := postgres.New(db)
	localWarigooBasePath := localWarigooBasePathFromEnv()
	client := func(basePath, token string) application.Provider {
		return providerhttp.NewWithLocalWarigoo(basePath, token, localWarigooBasePath)
	}
	sandbox := providerhttp.SandboxClient()
	service := application.New(repo, catalog, repo, keys, client, queue != "" || localWarigooBasePath != "").WithLocalWarigooBasePath(localWarigooBasePath).WithStock(repo).WithIncoming(repo, orders).WithNotices(notices).WithSettlements(repo).WithOrderProgress(repo).WithPrices(repo).
		WithVendorProbes(map[string]application.VendorProbe{
			"pedidosya": pedidosya.Adapter{Client: sandbox},
			"rappi":     rappi.Adapter{Client: sandbox},
		})
	return cataloghttp.New(service, target, identity), service
}

type localDeliveryProcessor interface {
	Process(context.Context, string) error
	ProcessStock(context.Context, domain.StockTask) error
	ProcessPrice(context.Context, domain.PriceTask) error
	ProcessOrderProgress(context.Context, domain.OrderProgressTask) error
}

func registerLocalDeliverySenders(senders map[string]asyncsignals.Sender, service localDeliveryProcessor) {
	senders["delivery_catalog"] = asyncsignals.SenderFunc(func(ctx context.Context, signals []asyncsignals.Signal) error {
		var errs []error
		for _, signal := range signals {
			var payload struct {
				PublicationID string `json:"publicationId"`
			}
			if json.Unmarshal(signal.Payload, &payload) != nil || payload.PublicationID == "" {
				continue
			}
			if err := service.Process(ctx, payload.PublicationID); err != nil {
				errs = append(errs, err)
			}
		}
		return errors.Join(errs...)
	})
	senders["delivery_stock"] = asyncsignals.SenderFunc(func(ctx context.Context, signals []asyncsignals.Signal) error {
		var errs []error
		for _, signal := range signals {
			var task domain.StockTask
			if json.Unmarshal(signal.Payload, &task) != nil {
				continue
			}
			if err := service.ProcessStock(ctx, task); err != nil {
				errs = append(errs, err)
			}
		}
		return errors.Join(errs...)
	})
	senders["delivery_price"] = asyncsignals.SenderFunc(func(ctx context.Context, signals []asyncsignals.Signal) error {
		var errs []error
		for _, signal := range signals {
			var task domain.PriceTask
			if json.Unmarshal(signal.Payload, &task) != nil {
				continue
			}
			if err := service.ProcessPrice(ctx, task); err != nil {
				errs = append(errs, err)
			}
		}
		return errors.Join(errs...)
	})
	senders["delivery_order_status"] = asyncsignals.SenderFunc(func(ctx context.Context, signals []asyncsignals.Signal) error {
		var errs []error
		for _, signal := range signals {
			var task domain.OrderProgressTask
			if json.Unmarshal(signal.Payload, &task) != nil {
				continue
			}
			if err := service.ProcessOrderProgress(ctx, task); err != nil {
				errs = append(errs, err)
			}
		}
		return errors.Join(errs...)
	})
}
