package postgres

import (
	"os"
	"strings"
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/orders/domain"
)

// El listado de Pedidos solo usa orders_operational_list_idx si su ORDER BY repite la
// expresión del índice; un cambio de un lado sin el otro vuelve al recorrido completo.
func TestListOrderMatchesIndex(t *testing.T) {
	raw, err := os.ReadFile("../../../../../migrations/000146_orders_operational_list_index.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	expression := strings.TrimSuffix(listOrderSQL, ", created_at DESC")
	if !strings.Contains(string(raw), "("+expression+")") {
		t.Fatalf("orders_operational_list_idx no repite el orden del listado: %s", expression)
	}
}

func TestSortMergedOrdersPreservesOperationalAndAttentionPriority(t *testing.T) {
	normal := []domain.Order{
		{ID: "done", Status: "entregado", CreatedAt: "2026-12-22T12:10:00-05"},
		{ID: "ext", Status: "nuevo", CreatedAt: "2026-12-22T12:05:00-05", ExternalPending: true},
		{ID: "active", Status: "confirmado", CreatedAt: "2026-12-22T12:00:00-05"},
	}
	sortMergedOrders(normal, false)
	if normal[0].ID != "ext" || normal[1].ID != "active" || normal[2].ID != "done" {
		t.Fatalf("unexpected normal order: %+v", normal)
	}

	attention := []domain.Order{
		{ID: "prep", Status: "confirmado", CreatedAt: "2026-12-22T12:00:00-05", Attention: &domain.OrderAttention{Reason: "preparation", Since: "2026-12-22T12:00:00-05:00"}},
		{ID: "ext", Status: "nuevo", CreatedAt: "2026-12-22T12:02:00-05", ExternalPending: true, Attention: &domain.OrderAttention{Reason: "new", Since: "2026-12-22T12:02:00-05:00"}},
		{ID: "ready", Status: "listo", CreatedAt: "2026-12-22T12:01:00-05", Attention: &domain.OrderAttention{Reason: "ready", Since: "2026-12-22T12:01:00-05:00"}},
	}
	sortMergedOrders(attention, true)
	if attention[0].ID != "ready" || attention[1].ID != "ext" || attention[2].ID != "prep" {
		t.Fatalf("unexpected attention order: %+v", attention)
	}
}
