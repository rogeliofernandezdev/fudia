package postgres

import (
	"fmt"
	"github.com/foods-platform/foods-backend/internal/modules/reporting/domain"
	"testing"
)

// Reference plan used before the period-first optimization. Kept only in the
// benchmark to compare work against a large history with a small selected range.
const legacyPaidOrdersBenchmarkSQL = `
paid_orders AS MATERIALIZED (
  SELECT o.id FROM orders o CROSS JOIN bounds b
  JOIN LATERAL (
    SELECT max(p.created_at) AS last_paid_at FROM payments p
    WHERE p.order_id=o.id AND p.organization_id=o.organization_id AND p.location_id=o.location_id
  ) pay ON true
  WHERE o.organization_id=$1 AND o.location_id=$2 AND o.status<>'cancelado'
    AND o.paid_amount>=o.total AND pay.last_paid_at>=b.start_at AND pay.last_paid_at<b.end_at
    AND ($5='' OR CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END=$5)
)`

func BenchmarkReportPaidOrdersWindow(b *testing.B) {
	f := newReportsFixture(b)
	f.exec(b, `WITH historical AS (
    INSERT INTO orders(organization_id,location_id,channel,total,paid_amount)
    SELECT $1::uuid,$2::uuid,'salon',1,1 FROM generate_series(1,10000)
    RETURNING id,organization_id,location_id
  ) INSERT INTO payments(organization_id,location_id,order_id,amount,method,created_at)
    SELECT organization_id,location_id,id,1,'cash','2020-01-01T12:00:00Z' FROM historical`, f.s.OrganizationID, f.s.LocationID)
	current := f.order(b, "salon", "10", "10")
	f.payment(b, current, "10", "cash", "2026-11-01T12:00:00Z")
	f.exec(b, `ANALYZE orders; ANALYZE payments`)
	for _, tc := range []struct{ name, paid string }{{"history-first", legacyPaidOrdersBenchmarkSQL}, {"period-first", reportPaidOrdersSQL}} {
		b.Run(tc.name, func(b *testing.B) {
			query := `WITH ` + reportWindowBoundsSQL + `,` + tc.paid + ` SELECT count(*) FROM paid_orders`
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				var count int
				if err := f.tx.QueryRow(f.ctx, query, f.s.OrganizationID, f.s.LocationID, "2026-11-01", "2026-11-02", "").Scan(&count); err != nil {
					b.Fatal(err)
				}
				if count != 1 {
					b.Fatalf("got %d paid orders, want 1", count)
				}
			}
		})
	}
}

// Measures complete financial projections, including broad ranges. The shared
// fixture keeps SQL and client/network costs in the measurement; no mock data
// is substituted for query results.
func BenchmarkReportsWithVolume(b *testing.B) {
	f := newReportsFixture(b)
	for _, period := range []struct {
		count int
		at    string
	}{{20000, "2020-01-01T12:00:00Z"}, {10000, "2026-11-01T12:00:00Z"}} {
		f.exec(b, `WITH seeded AS (
      INSERT INTO orders(organization_id,location_id,channel,total,paid_amount)
      SELECT $1::uuid,$2::uuid,'salon',2,2 FROM generate_series(1,$3::int)
      RETURNING id,organization_id,location_id
    ) INSERT INTO payments(organization_id,location_id,order_id,amount,method,created_at)
      SELECT organization_id,location_id,id,2,'cash',$4::timestamptz+(row_number() OVER () % 30)*interval '1 day' FROM seeded`, f.s.OrganizationID, f.s.LocationID, period.count, period.at)
	}
	category := f.id(b, `INSERT INTO menu_categories(organization_id,name) VALUES($1,'Platos') RETURNING id::text`, f.s.OrganizationID)
	product := f.id(b, `INSERT INTO products(organization_id,category_id) VALUES($1,$2) RETURNING id::text`, f.s.OrganizationID, category)
	f.exec(b, `INSERT INTO order_items SELECT $1,id,$2,'Plato',1,2 FROM orders WHERE organization_id=$1`, f.s.OrganizationID, product)
	f.exec(b, `CREATE INDEX ON order_items(organization_id,order_id); ANALYZE orders; ANALYZE payments; ANALYZE order_items`)
	for _, days := range []int{1, 30} {
		meta := domain.ReportMeta{From: "2026-11-01", To: fmt.Sprintf("2026-11-%02d", days)}
		b.Run(fmt.Sprintf("sales-%dd", days), func(b *testing.B) {
			for i := 0; i < b.N; i++ {
				r, err := f.repo.SalesReport(f.ctx, f.s, meta, nil)
				if err != nil {
					b.Fatal(err)
				}
				if r.Summary.PaidOrders == 0 {
					b.Fatal("expected paid orders")
				}
			}
		})
		b.Run(fmt.Sprintf("products-%dd", days), func(b *testing.B) {
			for i := 0; i < b.N; i++ {
				r, err := f.repo.ProductsReport(f.ctx, f.s, meta)
				if err != nil {
					b.Fatal(err)
				}
				if len(r.Products) != 1 {
					b.Fatal("expected one ranked product")
				}
			}
		})
	}
}
