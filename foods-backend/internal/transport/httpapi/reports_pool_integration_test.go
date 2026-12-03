package httpapi

import (
	"context"
	"testing"
	"time"

	reportapp "github.com/foods-platform/foods-backend/internal/modules/reporting/application"
	reportpg "github.com/foods-platform/foods-backend/internal/modules/reporting/infrastructure/postgres"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestBusinessReportDoesNotAcquireOperationalConnections(t *testing.T) {
	operational := integrationPool(t)
	s := seedInventoryScope(t, operational)
	if _, err := operational.Exec(context.Background(), `INSERT INTO organization_modules(organization_id,module_key,active) VALUES($1,'reportes',true) ON CONFLICT(organization_id,module_key) DO UPDATE SET active=true`, s.OrganizationID); err != nil {
		t.Fatal(err)
	}
	reader, err := database.NewReportPool(context.Background(), operational)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(reader.Close)
	service := reportapp.New(nil, database.NewUnitOfWork(reader), nil).WithReports(reportpg.New(reader))
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	held := make([]*pgxpool.Conn, 0, operational.Config().MaxConns)
	defer func() {
		for _, conn := range held {
			conn.Release()
		}
	}()
	for range operational.Config().MaxConns {
		conn, err := operational.Acquire(ctx)
		if err != nil {
			t.Fatal(err)
		}
		held = append(held, conn)
	}
	report, err := service.Report(ctx, s, "sales", "2026-11-01", "2026-11-30", "")
	if err != nil {
		t.Fatalf("report attempted to use the occupied operational pool: %v", err)
	}
	if report.Sales == nil || report.Meta.LocationName == "" || report.Sales.Summary.PaidOrders != 0 {
		t.Fatalf("unexpected report: %+v", report)
	}
}
