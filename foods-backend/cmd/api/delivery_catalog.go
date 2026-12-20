package main

import (
	"os"
	"strings"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/application"
	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/infrastructure/postgres"
	cataloghttp "github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/transport/http"
	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/transport/warigoo"
	"github.com/jackc/pgx/v5/pgxpool"
)

func deliveryCatalogTasksConfig() (queue, target, identity string) {
	return strings.TrimSpace(os.Getenv("WARIGOO_CATALOG_TASKS_QUEUE")),
		strings.TrimRight(strings.TrimSpace(os.Getenv("LIVE_TASKS_TARGET")), "/"),
		strings.TrimSpace(os.Getenv("CONCIERGE_CLOUD_TASKS_IDENTITY"))
}

func warigooCatalogClient() *warigoo.Client {
	return warigoo.New(os.Getenv("WARIGOO_API_URL"), os.Getenv("WARIGOO_INTEGRATION_TOKEN"), os.Getenv("WARIGOO_CALLBACK_TOKEN"))
}

func newDeliveryCatalog(db *pgxpool.Pool, catalog application.Catalog) *cataloghttp.Handler {
	provider := warigooCatalogClient()
	queue, target, identity := deliveryCatalogTasksConfig()
	if !provider.Enabled() {
		return cataloghttp.New(application.New(postgres.New(db), catalog, provider, false), "", "", "")
	}
	queued := queue != ""
	if !queued {
		target, identity = "", ""
	}
	return cataloghttp.New(application.New(postgres.New(db), catalog, provider, queued), os.Getenv("WARIGOO_CALLBACK_TOKEN"), target, identity)
}
