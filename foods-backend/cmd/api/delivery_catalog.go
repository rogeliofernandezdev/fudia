package main

import (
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
	orderscontracts "github.com/foods-platform/foods-backend/internal/modules/orders/contracts"
	"github.com/foods-platform/foods-backend/internal/platform/secretbox"
	"github.com/jackc/pgx/v5/pgxpool"
)

func deliveryCatalogTasksConfig() (queue, target, identity string) {
	target = strings.TrimRight(strings.TrimSpace(os.Getenv("DELIVERY_CATALOG_TASKS_TARGET")), "/")
	if target == "" {
		target = strings.TrimRight(strings.TrimSpace(os.Getenv("LIVE_TASKS_TARGET")), "/")
	}
	return strings.TrimSpace(os.Getenv("DELIVERY_CATALOG_TASKS_QUEUE")), target,
		strings.TrimSpace(os.Getenv("CONCIERGE_CLOUD_TASKS_IDENTITY"))
}

func newDeliveryCatalog(db *pgxpool.Pool, catalog application.Catalog, orders orderscontracts.ExternalPickupWriter) *cataloghttp.Handler {
	keys, err := secretbox.FromEnv("FUDIA_DELIVERY_CATALOG")
	if err != nil && !errors.Is(err, secretbox.ErrNotConfigured) {
		slog.Warn("delivery catalog credential storage unavailable", "error", err)
	}
	queue, target, identity := deliveryCatalogTasksConfig()
	if queue == "" {
		target, identity = "", ""
	}
	repo := postgres.New(db)
	localWarigooBasePath := ""
	if os.Getenv("K_SERVICE") == "" && os.Getenv("K_REVISION") == "" {
		localWarigooBasePath = domain.LocalWarigooBasePath(os.Getenv("DELIVERY_CATALOG_WARIGOO_LOCAL_BASE_PATH"))
	}
	client := func(basePath, token string) application.Provider {
		return providerhttp.NewWithLocalWarigoo(basePath, token, localWarigooBasePath)
	}
	sandbox := providerhttp.SandboxClient()
	service := application.New(repo, catalog, repo, keys, client, queue != "").WithLocalWarigooBasePath(localWarigooBasePath).WithStock(repo).WithIncoming(repo, orders).WithSettlements(repo).WithOrderProgress(repo).WithPrices(repo).
		WithVendorProbes(map[string]application.VendorProbe{
			"pedidosya": pedidosya.Adapter{Client: sandbox},
			"rappi":     rappi.Adapter{Client: sandbox},
		})
	return cataloghttp.New(service, target, identity)
}
