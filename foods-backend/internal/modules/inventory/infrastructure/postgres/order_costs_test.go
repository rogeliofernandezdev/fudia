package postgres

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/jackc/pgx/v5/pgxpool"
	"os"
	"strconv"
	"testing"
)

func TestOrderCostSnapshotsPreserveValuationAndKeepMissingCostsUnknown(t *testing.T) {
	if os.Getenv("DATABASE_URL") == "" {
		t.Skip("DATABASE_URL no configurado")
	}
	pool, err := pgxpool.New(context.Background(), os.Getenv("DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	tx, err := pool.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	ctx := database.WithTransaction(context.Background(), pool, tx)
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := tx.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`CREATE TEMP TABLE orders(id uuid,organization_id uuid,location_id uuid);
 CREATE TEMP TABLE order_items(id uuid DEFAULT gen_random_uuid(),organization_id uuid,order_id uuid,product_id uuid,item_type text,qty numeric,created_at timestamptz DEFAULT now());
 CREATE TEMP TABLE products(id uuid,organization_id uuid,category_id uuid,quantity_control text);
 CREATE TEMP TABLE menu_categories(id uuid,organization_id uuid,name text);
 CREATE TEMP TABLE product_recipes(id uuid,organization_id uuid,product_id uuid,active boolean,yield_quantity numeric,consumption_mode text);
 CREATE TEMP TABLE product_recipe_items(recipe_id uuid,organization_id uuid,inventory_item_id uuid,quantity numeric,waste_percent numeric);
 CREATE TEMP TABLE inventory_items(id uuid,organization_id uuid,product_id uuid,active boolean);
 CREATE TEMP TABLE stock_balances(organization_id uuid,location_id uuid,inventory_item_id uuid,average_unit_cost numeric);
 CREATE TEMP TABLE kitchen_batch_allocations(organization_id uuid,location_id uuid,order_id uuid,product_id uuid,quantity numeric,unit_cost numeric,created_at timestamptz DEFAULT now());
 CREATE TEMP TABLE order_item_combo_selections(organization_id uuid,order_item_id uuid,option_product_id uuid,quantity integer);
 CREATE TEMP TABLE order_item_modifier_selections(organization_id uuid,order_item_id uuid);
 CREATE TEMP TABLE order_item_cost_snapshots(order_item_id uuid PRIMARY KEY,organization_id uuid,location_id uuid,category_name text,total_cost numeric);`)
	var org, loc, order, product, recipe, ingredient, missing, combo, batchProduct string
	if err := tx.QueryRow(ctx, `SELECT gen_random_uuid()::text,gen_random_uuid()::text,gen_random_uuid()::text,gen_random_uuid()::text,gen_random_uuid()::text,gen_random_uuid()::text,gen_random_uuid()::text,gen_random_uuid()::text,gen_random_uuid()::text`).Scan(&org, &loc, &order, &product, &recipe, &ingredient, &missing, &combo, &batchProduct); err != nil {
		t.Fatal(err)
	}
	exec(`INSERT INTO orders VALUES($1,$2,$3);`, order, org, loc)
	exec(`INSERT INTO products VALUES($1,$2,NULL,'none'),($3,$2,NULL,'none'),($4,$2,NULL,'none')`, product, org, missing, batchProduct)
	exec(`INSERT INTO product_recipes VALUES($1,$2,$3,true,2,'on_sale'),(gen_random_uuid(),$2,$4,true,1,'batch')`, recipe, org, product, batchProduct)
	exec(`INSERT INTO product_recipe_items VALUES($1,$2,$3,2,20)`, recipe, org, ingredient)
	exec(`INSERT INTO stock_balances VALUES($1,$2,$3,8)`, org, loc, ingredient)
	var line, unknown, oldLine, comboLine, batchLine string
	insert := func(productID, kind string, qty int) string {
		t.Helper()
		var id string
		if err := tx.QueryRow(ctx, `INSERT INTO order_items(organization_id,order_id,product_id,item_type,qty) VALUES($1,$2,$3,$4,$5) RETURNING id::text`, org, order, productID, kind, qty).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	line = insert(product, "product", 2)
	unknown = insert(missing, "product", 1)
	oldLine = insert(product, "product", 1)
	exec(`UPDATE order_items SET created_at=now()-interval '1 day' WHERE id=$1`, oldLine)
	comboLine = insert(combo, "combo", 1)
	exec(`INSERT INTO order_item_combo_selections VALUES($1,$2,$3,4)`, org, comboLine, product)
	batchLine = insert(batchProduct, "product", 2)
	exec(`INSERT INTO kitchen_batch_allocations VALUES($1,$2,$3,$4,2,7,now())`, org, loc, order, batchProduct)
	r := NewStock(pool)
	s := scope{OrganizationID: org, LocationID: loc}
	if err := r.CaptureOrderCosts(ctx, s, order, true); err != nil {
		t.Fatal(err)
	}
	var cost *string
	check := func(id, want string) {
		t.Helper()
		if err := tx.QueryRow(ctx, `SELECT total_cost::text FROM order_item_cost_snapshots WHERE order_item_id=$1`, id).Scan(&cost); err != nil {
			t.Fatal(err)
		}
		if want == "" {
			if cost != nil {
				t.Fatalf("expected unknown: %s", *cost)
			}
		} else if cost == nil || numericCost(*cost) != numericCost(want) {
			t.Fatalf("cost got %v want %s", cost, want)
		}
	}
	check(line, "20.00000000000000000000")
	check(unknown, "")
	check(comboLine, "40.00000000000000000000")
	check(batchLine, "14.0000000000000000")
	var count int
	tx.QueryRow(ctx, `SELECT count(*) FROM order_item_cost_snapshots WHERE order_item_id=$1`, oldLine).Scan(&count)
	if count != 0 {
		t.Fatal("backfilled an old sale with current costs")
	}
	exec(`UPDATE stock_balances SET average_unit_cost=99; UPDATE product_recipe_items SET quantity=99;`)
	if err := r.CaptureOrderCosts(ctx, s, order, true); err != nil {
		t.Fatal(err)
	}
	check(line, "20.00000000000000000000")
	// A recipe with one known ingredient and one missing valuation is incomplete.
	exec(`INSERT INTO product_recipe_items VALUES($1,$2,$3,1,0)`, recipe, org, missing)
	incomplete := insert(product, "product", 1)
	if err := r.CaptureOrderCosts(ctx, s, order, true); err != nil {
		t.Fatal(err)
	}
	check(incomplete, "")
}

func numericCost(raw string) float64 { value, _ := strconv.ParseFloat(raw, 64); return value }
