package livestate

import "strings"

// Same view cadence as meta.liveThrottle; the producer also coalesces expensive
// reads, so a burst cannot turn into one report query per committed row.
func ThrottleMilliseconds(source string) int {
	switch {
	case strings.HasPrefix(source, "/v1/admin/dashboard"), strings.HasPrefix(source, "/v1/admin/reports"):
		return 15000
	case strings.HasPrefix(source, "/v1/admin/attendance"):
		return 1500
	case strings.HasPrefix(source, "/v1/admin/cash-shifts/") && (strings.HasSuffix(source, "/report") || strings.HasSuffix(source, "/tips")):
		return 5000
	case strings.HasPrefix(source, "/v1/admin/customers"):
		return 1000
	case strings.Contains(source, "/pay-devices"):
		return 1000
	case strings.HasPrefix(source, "/v1/admin/reservations"), strings.HasPrefix(source, "/v1/admin/personnel-payments"):
		return 1000
	default:
		return 0
	}
}

// Technical read-model dependencies, shared by admission and publication.
// Values are transport topics, never a frontend business catalogue.
func Topics(path string) []string {
	if path == "/v1/delivery-partner/panel" || path == "/v1/delivery-partner/session" {
		return []string{"delivery-partner"}
	}
	if path == "/v1/platform/whatsapp-channels/link" || strings.HasPrefix(path, "/v1/platform/whatsapp-link-sessions/") {
		return []string{"whatsapp-link"}
	}
	path = strings.TrimPrefix(path, "/v1/admin/")
	if path == "inventory" || strings.HasPrefix(path, "inventory/items/") {
		return []string{"inventory", "purchases", "availability", "catalog"}
	}
	if strings.HasPrefix(path, "locations/") && strings.Contains(path, "/pay-devices") {
		return []string{"pay", "access"}
	}
	first := strings.Split(path, "/")[0]
	switch first {
	case "benefits":
		return []string{"catalog", "attendance", "purchases", "access"}
	case "third-parties":
		return []string{"catalog", "purchases", "delivery", "access"}
	case "third-party-types":
		return []string{"catalog", "access"}
	case "staff":
		return []string{"access", "attendance"}
	case "context", "me", "available-locations", "my-locations":
		return []string{"access"}
	case "locations":
		return []string{"access", "salon", "reservations"}
	case "subscription":
		return []string{"access"}
	case "organization":
		return []string{"access", "catalog"}
	case "notices":
		return []string{"notices"}
	case "customers":
		return []string{"customers", "orders", "payments"}
	case "cash-users", "cash-expense-categories":
		return []string{"cash", "access"}
	case "dashboard":
		return []string{"orders", "kitchen", "payments", "cash", "salon", "reservations", "availability", "delivery", "inventory"}
	case "pos":
		return []string{"cash", "orders", "kitchen", "payments", "delivery", "catalog", "reservations"}
	case "orders":
		return []string{"orders", "kitchen", "payments", "salon", "delivery", "catalog", "reservations"}
	case "kitchen", "kitchen-tickets":
		return []string{"orders", "kitchen", "catalog", "availability"}
	case "tables", "floor", "zones":
		return []string{"orders", "kitchen", "salon", "reservations", "payments"}
	case "reservations":
		return []string{"reservations", "salon", "payments"}
	case "pay-notifications", "pay-devices":
		return []string{"pay", "payments"}
	case "cash-shifts", "cash-registers", "payments", "sales", "expenses", "personnel-payments", "personnel-payment-requests":
		return []string{"cash", "payments", "orders", "attendance"}
	case "order-combos", "order-combo-details":
		return []string{"catalog", "availability", "inventory", "orders"}
	case "products", "categories", "combos", "modifiers", "product-availability", "product-images", "note-shortcuts", "preparations":
		return []string{"catalog", "availability", "inventory"}
	case "inventory", "stock-movements", "stock-balances", "stock-entries", "stock-adjustments", "stock-transfers":
		return []string{"inventory", "purchases", "availability"}
	case "purchases", "purchase-orders", "purchase-receipts", "purchase-returns", "suppliers", "purchase-inventory-items", "purchase-units", "purchase-combinations", "purchase-item-categories", "purchase-assignable-items", "purchase-linkable-products":
		return []string{"purchases", "inventory"}
	case "delivery":
		return []string{"delivery", "orders", "payments"}
	case "attendance", "personnel":
		return []string{"attendance"}
	case "einvoicing":
		return []string{"payments", "orders"}
	case "reports":
		return []string{"orders", "payments", "inventory", "cash", "purchases"}
	default:
		return nil
	}
}
