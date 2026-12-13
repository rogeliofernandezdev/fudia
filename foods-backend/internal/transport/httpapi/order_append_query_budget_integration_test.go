package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	auditpg "github.com/foods-platform/foods-backend/internal/modules/audit/infrastructure/postgres"
	inventoryapp "github.com/foods-platform/foods-backend/internal/modules/inventory/application"
	inventorypg "github.com/foods-platform/foods-backend/internal/modules/inventory/infrastructure/postgres"
	orderapp "github.com/foods-platform/foods-backend/internal/modules/orders/application"
	orderpg "github.com/foods-platform/foods-backend/internal/modules/orders/infrastructure/postgres"
	orderhttp "github.com/foods-platform/foods-backend/internal/modules/orders/transport/http"
	subscriptionapp "github.com/foods-platform/foods-backend/internal/modules/subscriptions/application"
	subscriptionpg "github.com/foods-platform/foods-backend/internal/modules/subscriptions/infrastructure/postgres"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type appendQueryCounter struct {
	enabled                        atomic.Bool
	statements, trips, moduleReads atomic.Int64
	recipeReads                    atomic.Int64
	delay                          time.Duration
	trace                          []string
}

func (c *appendQueryCounter) statement(sql string) {
	if !c.enabled.Load() {
		return
	}
	c.statements.Add(1)
	if c.delay > 0 {
		label := strings.Join(strings.Fields(sql), " ")
		if len(label) > 180 {
			label = label[:180]
		}
		c.trace = append(c.trace, label)
	}
	if strings.Contains(sql, "FROM organization_modules") {
		c.moduleReads.Add(1)
	}
	if strings.Contains(sql, "FROM product_recipes") && strings.Contains(sql, "product_id=ANY") {
		c.recipeReads.Add(1)
	}
}
func (c *appendQueryCounter) TraceQueryStart(ctx context.Context, _ *pgx.Conn, data pgx.TraceQueryStartData) context.Context {
	if c.enabled.Load() {
		c.trips.Add(1)
		c.statement(data.SQL)
	}
	return ctx
}
func (c *appendQueryCounter) TraceQueryEnd(context.Context, *pgx.Conn, pgx.TraceQueryEndData) {
	if c.enabled.Load() {
		time.Sleep(c.delay)
	}
}
func (c *appendQueryCounter) TraceBatchStart(ctx context.Context, _ *pgx.Conn, _ pgx.TraceBatchStartData) context.Context {
	if c.enabled.Load() {
		c.trips.Add(1)
	}
	return ctx
}
func (c *appendQueryCounter) TraceBatchQuery(_ context.Context, _ *pgx.Conn, data pgx.TraceBatchQueryData) {
	c.statement(data.SQL)
}
func (c *appendQueryCounter) TraceBatchEnd(context.Context, *pgx.Conn, pgx.TraceBatchEndData) {
	if c.enabled.Load() {
		time.Sleep(c.delay)
	}
}

// Use the production entitlement adapter as well as real orders/stock SQL.
// The general HTTP fixture has no stock entitlement adapter and would hide
// repeated module reads. Optional latency applies once per network trip, never
// once per statement inside a batch; all data lives in disposable PostgreSQL.
func TestAppendConsumptionQueryBudget(t *testing.T) {
	base := integrationPool(t)
	s := seedInventoryScope(t, base)
	ctx := context.Background()
	if _, err := base.Exec(ctx, `INSERT INTO organization_modules(organization_id,module_key,active)
		VALUES($1,'recetas',true),($1,'inventario',true) ON CONFLICT(organization_id,module_key) DO UPDATE SET active=true`, s.OrganizationID); err != nil {
		t.Fatal(err)
	}
	var productID, tableID string
	if err := base.QueryRow(ctx, `INSERT INTO products(organization_id,sku,name,price,product_type,quantity_control,service_destination)
		VALUES($1,'latency-product','Lomo saltado',10,'prepared','none','kitchen') RETURNING id`, s.OrganizationID).Scan(&productID); err != nil {
		t.Fatal(err)
	}
	if err := base.QueryRow(ctx, `INSERT INTO tables(organization_id,location_id,name,seats,zone,qr_token)
		VALUES($1,$2,'Mesa de prueba',4,'Principal',gen_random_uuid()::text) RETURNING id`, s.OrganizationID, s.LocationID).Scan(&tableID); err != nil {
		t.Fatal(err)
	}
	counter := &appendQueryCounter{}
	if os.Getenv("FUDIA_LATENCY_PROFILE") == "1" {
		counter.delay = 150 * time.Millisecond
	}
	cfg := base.Config().Copy()
	cfg.ConnConfig.Tracer = counter
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	work, audit := database.NewUnitOfWork(pool), auditpg.New(pool)
	stock := inventoryapp.NewStock(inventorypg.NewStock(pool), work, audit).
		WithModuleAccess(subscriptionapp.NewAccess(subscriptionpg.NewAccess(pool)))
	handler := orderhttp.New(orderapp.New(orderpg.New(pool), work, audit, stock))
	created := idempotentRequest(handler.CreateOrder, s, "", "profile-create", fmt.Sprintf(`{"channel":"salon","tableId":%q,"sendToKitchen":true,"items":[{"productId":%q,"qty":1}]}`, tableID, productID))
	if created.Code != 201 {
		t.Fatalf("create: %d %s", created.Code, created.Body.String())
	}
	var initial order
	if json.Unmarshal(created.Body.Bytes(), &initial) != nil {
		t.Fatal("invalid create response")
	}
	appendBody := func(key string) string {
		return fmt.Sprintf(`{"requestKey":%q,"items":[{"productId":%q,"qty":1}]}`, key, productID)
	}
	warmup := idempotentRequest(handler.AppendOrderItems, s, initial.ID, "profile-warmup", appendBody("profile-warmup"))
	if warmup.Code != 200 {
		t.Fatalf("warmup: %d %s", warmup.Code, warmup.Body.String())
	}
	counter.enabled.Store(true)
	started := time.Now()
	result := idempotentRequest(handler.AppendOrderItems, s, initial.ID, "profile-measure", appendBody("profile-measure"))
	elapsed := time.Since(started)
	counter.enabled.Store(false)
	if result.Code != 200 {
		t.Fatalf("append: %d %s", result.Code, result.Body.String())
	}
	var confirmed order
	if json.Unmarshal(result.Body.Bytes(), &confirmed) != nil || len(confirmed.Items) != 3 || len(confirmed.ServiceItems) != 3 || confirmed.Total != "30.00" {
		t.Fatalf("incomplete append: %s", result.Body.String())
	}
	t.Logf("append statements=%d network_trips=%d module_reads=%d simulated_rtt_ms=%d elapsed_ms=%d", counter.statements.Load(), counter.trips.Load(), counter.moduleReads.Load(), counter.delay.Milliseconds(), elapsed.Milliseconds())
	for i, statement := range counter.trace {
		t.Logf("statement %d: %s", i+1, statement)
	}
	if counter.moduleReads.Load() != 1 {
		t.Errorf("module source read %d times in one transaction; want 1", counter.moduleReads.Load())
	}
	if counter.recipeReads.Load() != 1 {
		t.Errorf("recipe source read %d times; want 1 shared quantity/ingredient snapshot", counter.recipeReads.Load())
	}
	if counter.trips.Load() > 15 {
		t.Errorf("append exceeded its budget: %d database trips; want at most 15", counter.trips.Load())
	}
}
