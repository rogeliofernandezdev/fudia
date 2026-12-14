package domain

import (
	"strings"
	"time"
)

type ReportKey string

const (
	ReportSales           ReportKey = "sales"
	ReportProfitability   ReportKey = "profitability"
	ReportProducts        ReportKey = "products"
	ReportWaiters         ReportKey = "waiters"
	ReportCash            ReportKey = "cash"
	ReportCancellations   ReportKey = "cancellations"
	ReportInventory       ReportKey = "inventory"
	ReportCustomersFiscal ReportKey = "customers_fiscal"
)

const MaxReportRangeDays = 366

func ParseReportKey(raw string) (ReportKey, bool) {
	switch ReportKey(strings.TrimSpace(raw)) {
	case ReportProfitability, ReportSales, ReportProducts, ReportWaiters, ReportCash, ReportCancellations, ReportInventory, ReportCustomersFiscal:
		return ReportKey(strings.TrimSpace(raw)), true
	default:
		return "", false
	}
}

type ReportFilter struct {
	Key     ReportKey
	From    string
	To      string
	Channel string
}

func ParseReportFilter(rawKey, rawFrom, rawTo, rawChannel string) (ReportFilter, string) {
	key, ok := ParseReportKey(rawKey)
	if !ok {
		return ReportFilter{}, "El tipo de informe solicitado no es válido."
	}
	from := strings.TrimSpace(rawFrom)
	to := strings.TrimSpace(rawTo)
	if from != "" {
		if _, err := time.Parse("2006-01-02", from); err != nil {
			return ReportFilter{}, "La fecha inicial debe tener formato AAAA-MM-DD."
		}
	}
	if to != "" {
		if _, err := time.Parse("2006-01-02", to); err != nil {
			return ReportFilter{}, "La fecha final debe tener formato AAAA-MM-DD."
		}
	}
	if from != "" && to != "" {
		start, _ := time.Parse("2006-01-02", from)
		end, _ := time.Parse("2006-01-02", to)
		if start.After(end) {
			return ReportFilter{}, "La fecha inicial no puede ser posterior a la fecha final."
		}
		if int(end.Sub(start).Hours()/24)+1 > MaxReportRangeDays {
			return ReportFilter{}, "El rango máximo permitido por informe es de 366 días."
		}
	}
	channel := strings.TrimSpace(rawChannel)
	if key == ReportProfitability && channel != "" {
		return ReportFilter{}, "El informe de rentabilidad abarca todos los canales del local activo."
	}
	// Old clients used the QR origin as a channel; it is table service.
	if channel == "whatsapp" {
		channel = "salon"
	}
	switch channel {
	case "", "salon", "recojo", "delivery":
	default:
		return ReportFilter{}, "El canal seleccionado no es válido."
	}
	return ReportFilter{Key: key, From: from, To: to, Channel: channel}, ""
}

type ReportCapabilities struct {
	PlatformAdmin       bool
	CashExpectedVisible bool
	OrdersRead          bool
	MenuRead            bool
	CashRead            bool
	ExpensesRead        bool
	InventoryRead       bool
	PurchasesRead       bool
	CustomersRead       bool
	Modules             map[string]bool
}

func (c ReportCapabilities) HasModule(key string) bool {
	if c.PlatformAdmin {
		return true
	}
	return c.Modules[key]
}

func (c ReportCapabilities) CanOpen(key ReportKey) bool {
	if c.PlatformAdmin {
		return true
	}
	switch key {
	case ReportProfitability:
		return c.OrdersRead && c.InventoryRead && c.HasModule("reportes") && c.HasModule("recetas") && c.HasModule("inventario")
	case ReportSales:
		return c.HasModule("reportes")
	case ReportProducts:
		return c.OrdersRead || c.MenuRead
	case ReportWaiters, ReportCancellations:
		return c.OrdersRead
	case ReportCash:
		return c.CashRead
	case ReportInventory:
		return c.CanReadInventory() || c.CanReadPurchases()
	case ReportCustomersFiscal:
		return c.CanReadCustomers() || c.CanReadFiscal()
	default:
		return false
	}
}

func (c ReportCapabilities) CanReadExpenses() bool {
	return c.PlatformAdmin || (c.ExpensesRead && c.HasModule("costos"))
}
func (c ReportCapabilities) CanReadInventory() bool {
	return c.PlatformAdmin || (c.InventoryRead && (c.HasModule("inventario") || c.HasModule("kardex")))
}
func (c ReportCapabilities) CanReadPurchases() bool {
	return c.PlatformAdmin || (c.PurchasesRead && c.HasModule("compras"))
}
func (c ReportCapabilities) CanReadCustomers() bool {
	return c.PlatformAdmin || (c.CustomersRead && c.HasModule("clientes"))
}
func (c ReportCapabilities) CanReadFiscal() bool {
	return c.PlatformAdmin || (c.OrdersRead && c.HasModule("facturacion"))
}

type ReportChannelOption struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

type ReportMeta struct {
	ChannelOptions   []ReportChannelOption `json:"channelOptions"`
	ReportKey        ReportKey             `json:"reportKey"`
	From             string                `json:"from"`
	To               string                `json:"to"`
	Channel          string                `json:"channel,omitempty"`
	Timezone         string                `json:"timezone"`
	Country          string                `json:"country"`
	Currency         string                `json:"currency"`
	CurrencySymbol   string                `json:"currencySymbol"`
	CurrencyPosition string                `json:"currencyPosition"`
	CurrencyDecimals int                   `json:"currencyDecimals"`
	OrganizationName string                `json:"organizationName"`
	LocationName     string                `json:"locationName"`
	GeneratedAt      string                `json:"generatedAt"`
}

type ReportEnvelope struct {
	Profitability   *ProfitabilityReport   `json:"profitability,omitempty"`
	Meta            ReportMeta             `json:"meta"`
	Sales           *SalesReport           `json:"sales,omitempty"`
	Products        *ProductsReport        `json:"products,omitempty"`
	Waiters         *WaitersReport         `json:"waiters,omitempty"`
	Cash            *CashReport            `json:"cash,omitempty"`
	Cancellations   *CancellationsReport   `json:"cancellations,omitempty"`
	Inventory       *InventoryReport       `json:"inventory,omitempty"`
	CustomersFiscal *CustomersFiscalReport `json:"customersFiscal,omitempty"`
}

// 1. Ventas y medios de pago
type SalesReportSummary struct {
	SalesNet       string `json:"salesNet"`
	GrossCollected string `json:"grossCollected"`
	RefundsTotal   string `json:"refundsTotal"`
	TipsTotal      string `json:"tipsTotal"`
	DeliveryFees   string `json:"deliveryFees"`
	PaidOrders     int    `json:"paidOrders"`
	AverageTicket  string `json:"averageTicket"`
}
type SalesDayRow struct {
	Date           string `json:"date"`
	Orders         int    `json:"orders"`
	GrossCollected string `json:"grossCollected"`
	Refunds        string `json:"refunds"`
	SalesNet       string `json:"salesNet"`
	Tips           string `json:"tips"`
	AverageTicket  string `json:"averageTicket"`
}
type SalesChannelRow struct {
	Value         string  `json:"value"`
	Label         string  `json:"label"`
	Orders        int     `json:"orders"`
	SalesNet      string  `json:"salesNet"`
	AverageTicket string  `json:"averageTicket"`
	SharePercent  float64 `json:"sharePercent"`
}
type SalesPaymentMethodRow struct {
	Code           string  `json:"code"`
	Name           string  `json:"name"`
	AffectsCash    bool    `json:"affectsCash"`
	Transactions   int     `json:"transactions"`
	GrossCollected string  `json:"grossCollected"`
	Refunds        string  `json:"refunds"`
	NetAmount      string  `json:"netAmount"`
	Tips           string  `json:"tips"`
	SharePercent   float64 `json:"sharePercent"`
}
type SalesReport struct {
	Summary         SalesReportSummary      `json:"summary"`
	ByDay           []SalesDayRow           `json:"byDay"`
	ByChannel       []SalesChannelRow       `json:"byChannel"`
	ByPaymentMethod []SalesPaymentMethodRow `json:"byPaymentMethod"`
}

// 2. Productos y categorías
type ProductsReportSummary struct {
	TotalUnits         string `json:"totalUnits"`
	TotalRevenue       string `json:"totalRevenue"`
	DistinctProducts   int    `json:"distinctProducts"`
	DistinctCategories int    `json:"distinctCategories"`
}
type ProductRankingRow struct {
	ProductID    string  `json:"productId"`
	Name         string  `json:"name"`
	CategoryName string  `json:"categoryName"`
	Quantity     string  `json:"quantity"`
	Revenue      string  `json:"revenue"`
	Orders       int     `json:"orders"`
	AveragePrice string  `json:"averagePrice"`
	SharePercent float64 `json:"sharePercent"`
}
type CategoryRankingRow struct {
	CategoryName  string  `json:"categoryName"`
	ProductsCount int     `json:"productsCount"`
	Quantity      string  `json:"quantity"`
	Revenue       string  `json:"revenue"`
	SharePercent  float64 `json:"sharePercent"`
}
type ProductsReport struct {
	Summary    ProductsReportSummary `json:"summary"`
	Products   []ProductRankingRow   `json:"products"`
	Categories []CategoryRankingRow  `json:"categories"`
}

// 3. Mozos y atención
type WaitersReportSummary struct {
	TotalSales    string `json:"totalSales"`
	TotalOrders   int    `json:"totalOrders"`
	TotalTips     string `json:"totalTips"`
	ActiveStaff   int    `json:"activeStaff"`
	AverageTicket string `json:"averageTicket"`
}
type WaiterPerformanceRow struct {
	UserID          string  `json:"userId"`
	Name            string  `json:"name"`
	Orders          int     `json:"orders"`
	SalesNet        string  `json:"salesNet"`
	AverageTicket   string  `json:"averageTicket"`
	Tips            string  `json:"tips"`
	CancelledOrders int     `json:"cancelledOrders"`
	SharePercent    float64 `json:"sharePercent"`
}
type WaitersReport struct {
	Summary WaitersReportSummary   `json:"summary"`
	Items   []WaiterPerformanceRow `json:"items"`
}

// 4. Caja, turnos y gastos
type CashReportSummary struct {
	ShiftsCount         int     `json:"shiftsCount"`
	OpenShifts          int     `json:"openShifts"`
	ClosedShifts        int     `json:"closedShifts"`
	OpeningTotal        string  `json:"openingTotal"`
	ExpectedTotal       *string `json:"expectedTotal"`
	CountedTotal        string  `json:"countedTotal"`
	VarianceTotal       *string `json:"varianceTotal"`
	ExpensesTotal       string  `json:"expensesTotal"`
	ExpensesCount       int     `json:"expensesCount"`
	CashExpectedVisible bool    `json:"cashExpectedVisible"`
	ExpensesAvailable   bool    `json:"expensesAvailable"`
}
type CashShiftReportRow struct {
	ID             string  `json:"id"`
	RegisterName   string  `json:"registerName"`
	OpenedByName   string  `json:"openedByName"`
	ClosedByName   string  `json:"closedByName"`
	BusinessDate   string  `json:"businessDate"`
	Status         string  `json:"status"`
	OpeningAmount  string  `json:"openingAmount"`
	IncomeAmount   string  `json:"incomeAmount"`
	ExpenseAmount  string  `json:"expenseAmount"`
	ExpectedAmount *string `json:"expectedAmount"`
	CountedAmount  *string `json:"countedAmount"`
	VarianceAmount *string `json:"varianceAmount"`
	OpenedAt       string  `json:"openedAt"`
	ClosedAt       string  `json:"closedAt"`
}
type ExpenseCategoryRow struct {
	CategoryName string  `json:"categoryName"`
	Count        int     `json:"count"`
	Total        string  `json:"total"`
	SharePercent float64 `json:"sharePercent"`
}
type ExpenseReportRow struct {
	ID                string `json:"id"`
	BusinessDate      string `json:"businessDate"`
	CategoryName      string `json:"categoryName"`
	Description       string `json:"description"`
	PaymentMethodName string `json:"paymentMethodName"`
	CreatedByName     string `json:"createdByName"`
	Amount            string `json:"amount"`
}
type CashReport struct {
	Summary            CashReportSummary    `json:"summary"`
	Shifts             []CashShiftReportRow `json:"shifts"`
	ExpensesByCategory []ExpenseCategoryRow `json:"expensesByCategory"`
	Expenses           []ExpenseReportRow   `json:"expenses"`
}

// 5. Anulaciones y devoluciones
type CancellationsReportSummary struct {
	CancelledOrdersCount int    `json:"cancelledOrdersCount"`
	CancelledOrdersTotal string `json:"cancelledOrdersTotal"`
	RefundsCount         int    `json:"refundsCount"`
	RefundsTotal         string `json:"refundsTotal"`
	VoidedExpensesCount  int    `json:"voidedExpensesCount"`
	VoidedExpensesTotal  string `json:"voidedExpensesTotal"`
	ExpensesAvailable    bool   `json:"expensesAvailable"`
}
type CancelledOrderRow struct {
	ID           string `json:"id"`
	OrderCode    string `json:"orderCode"`
	Channel      string `json:"channel"`
	ChannelLabel string `json:"channelLabel"`
	CustomerName string `json:"customerName"`
	TableName    string `json:"tableName"`
	WaiterName   string `json:"waiterName"`
	Total        string `json:"total"`
	CreatedAt    string `json:"createdAt"`
	UpdatedAt    string `json:"updatedAt"`
}
type PaymentRefundRow struct {
	ID            string `json:"id"`
	OrderCode     string `json:"orderCode"`
	MethodName    string `json:"methodName"`
	Amount        string `json:"amount"`
	Reason        string `json:"reason"`
	Note          string `json:"note"`
	CreatedByName string `json:"createdByName"`
	CreatedAt     string `json:"createdAt"`
}
type VoidedExpenseRow struct {
	ID           string `json:"id"`
	BusinessDate string `json:"businessDate"`
	CategoryName string `json:"categoryName"`
	Description  string `json:"description"`
	Amount       string `json:"amount"`
	VoidReason   string `json:"voidReason"`
	VoidedByName string `json:"voidedByName"`
	VoidedAt     string `json:"voidedAt"`
}
type CancellationsReport struct {
	Summary         CancellationsReportSummary `json:"summary"`
	CancelledOrders []CancelledOrderRow        `json:"cancelledOrders"`
	Refunds         []PaymentRefundRow         `json:"refunds"`
	VoidedExpenses  []VoidedExpenseRow         `json:"voidedExpenses"`
}

// 6. Inventario y compras
type InventoryReportSummary struct {
	InventoryAvailable   bool   `json:"inventoryAvailable"`
	PurchasesAvailable   bool   `json:"purchasesAvailable"`
	StockItemsCount      int    `json:"stockItemsCount"`
	LowStockCount        int    `json:"lowStockCount"`
	OutOfStockCount      int    `json:"outOfStockCount"`
	StockValuation       string `json:"stockValuation"`
	WasteCount           int    `json:"wasteCount"`
	WasteValue           string `json:"wasteValue"`
	KitchenWastePortions int    `json:"kitchenWastePortions"`
	KitchenWasteValue    string `json:"kitchenWasteValue"`
	KitchenStaffPortions int    `json:"kitchenStaffPortions"`
	KitchenStaffValue    string `json:"kitchenStaffValue"`
	PurchasesCount       int    `json:"purchasesCount"`
	PurchasesTotal       string `json:"purchasesTotal"`
}
type KitchenLossRow struct {
	ProductID        string `json:"productId"`
	ProductName      string `json:"productName"`
	BatchesCount     int    `json:"batchesCount"`
	PreparedPortions int    `json:"preparedPortions"`
	SoldPortions     int    `json:"soldPortions"`
	WastePortions    int    `json:"wastePortions"`
	WasteValue       string `json:"wasteValue"`
	StaffPortions    int    `json:"staffPortions"`
	StaffValue       string `json:"staffValue"`
	TotalLossValue   string `json:"totalLossValue"`
}
type StockValuationRow struct {
	ItemID          string `json:"itemId"`
	Name            string `json:"name"`
	UnitName        string `json:"unitName"`
	Quantity        string `json:"quantity"`
	MinimumStock    string `json:"minimumStock"`
	AverageUnitCost string `json:"averageUnitCost"`
	TotalValue      string `json:"totalValue"`
	Status          string `json:"status"`
}
type StockAdjustmentRow struct {
	ID            string `json:"id"`
	ItemName      string `json:"itemName"`
	UnitName      string `json:"unitName"`
	MovementType  string `json:"movementType"`
	ReasonLabel   string `json:"reasonLabel"`
	QuantityDelta string `json:"quantityDelta"`
	ValueDelta    string `json:"valueDelta"`
	Observation   string `json:"observation"`
	CreatedByName string `json:"createdByName"`
	CreatedAt     string `json:"createdAt"`
}
type SupplierPurchaseRow struct {
	SupplierName  string  `json:"supplierName"`
	OrdersCount   int     `json:"ordersCount"`
	ReceivedCount int     `json:"receivedCount"`
	TotalAmount   string  `json:"totalAmount"`
	SharePercent  float64 `json:"sharePercent"`
}
type PurchaseOrderReportRow struct {
	ID           string `json:"id"`
	SupplierName string `json:"supplierName"`
	Status       string `json:"status"`
	ItemCount    int    `json:"itemCount"`
	Total        string `json:"total"`
	CreatedAt    string `json:"createdAt"`
	ExpectedAt   string `json:"expectedAt"`
}
type InventoryReport struct {
	Summary             InventoryReportSummary   `json:"summary"`
	Valuation           []StockValuationRow      `json:"valuation"`
	Adjustments         []StockAdjustmentRow     `json:"adjustments"`
	KitchenLosses       []KitchenLossRow         `json:"kitchenLosses"`
	PurchasesBySupplier []SupplierPurchaseRow    `json:"purchasesBySupplier"`
	Purchases           []PurchaseOrderReportRow `json:"purchases"`
}

// 7. Clientes y comprobantes fiscales
type CustomersFiscalSummary struct {
	CustomersAvailable      bool   `json:"customersAvailable"`
	FiscalAvailable         bool   `json:"fiscalAvailable"`
	ActiveCustomersInPeriod int    `json:"activeCustomersInPeriod"`
	RepeatCustomersInPeriod int    `json:"repeatCustomersInPeriod"`
	IdentifiedSalesTotal    string `json:"identifiedSalesTotal"`
	FiscalCount             int    `json:"fiscalCount"`
	InvoicesCount           int    `json:"invoicesCount"`
	ReceiptsCount           int    `json:"receiptsCount"`
	FiscalNetTotal          string `json:"fiscalNetTotal"`
	FiscalTaxTotal          string `json:"fiscalTaxTotal"`
	FiscalGrandTotal        string `json:"fiscalGrandTotal"`
}
type TopCustomerRow struct {
	CustomerID    string `json:"customerId"`
	DisplayName   string `json:"displayName"`
	DocumentLabel string `json:"documentLabel"`
	Segment       string `json:"segment"`
	OrdersInRange int    `json:"ordersInRange"`
	SpentInRange  string `json:"spentInRange"`
	AverageTicket string `json:"averageTicket"`
	TotalVisits   int    `json:"totalVisits"`
	LastOrderAt   string `json:"lastOrderAt"`
}
type FiscalTypeRow struct {
	DocumentType        string `json:"documentType"`
	Label               string `json:"label"`
	Count               int    `json:"count"`
	AcceptedCount       int    `json:"acceptedCount"`
	PendingOrErrorCount int    `json:"pendingOrErrorCount"`
	NetTotal            string `json:"netTotal"`
	TaxTotal            string `json:"taxTotal"`
	Total               string `json:"total"`
}
type FiscalDocumentReportRow struct {
	ID               string `json:"id"`
	DocumentType     string `json:"documentType"`
	DocumentLabel    string `json:"documentLabel"`
	FullNumber       string `json:"fullNumber"`
	IssueDate        string `json:"issueDate"`
	OrderCode        string `json:"orderCode"`
	CustomerName     string `json:"customerName"`
	CustomerDocument string `json:"customerDocument"`
	NetTotal         string `json:"netTotal"`
	TaxTotal         string `json:"taxTotal"`
	Total            string `json:"total"`
	Status           string `json:"status"`
}
type CustomersFiscalReport struct {
	Summary         CustomersFiscalSummary    `json:"summary"`
	TopCustomers    []TopCustomerRow          `json:"topCustomers"`
	FiscalByType    []FiscalTypeRow           `json:"fiscalByType"`
	FiscalDocuments []FiscalDocumentReportRow `json:"fiscalDocuments"`
}

// Unknown historical costs do not count as zero and are excluded from margin.
type ProfitabilityRow struct {
	Name          string   `json:"name"`
	CategoryName  string   `json:"categoryName"`
	Quantity      string   `json:"quantity"`
	SalesNet      string   `json:"salesNet"`
	Refunds       string   `json:"refunds"`
	CostedSales   string   `json:"costedSales"`
	RecordedCost  string   `json:"recordedCost"`
	GrossMargin   *string  `json:"grossMargin"`
	MarginPercent *float64 `json:"marginPercent"`
	UncostedSales string   `json:"uncostedSales"`
	UncostedLines int      `json:"uncostedLines"`
}
type ProfitabilitySummary struct {
	CourtesyCost  string   `json:"courtesyCost"`
	ProductCount  int      `json:"productCount"`
	SalesNet      string   `json:"salesNet"`
	Refunds       string   `json:"refunds"`
	CostedSales   string   `json:"costedSales"`
	RecordedCost  string   `json:"recordedCost"`
	GrossMargin   *string  `json:"grossMargin"`
	MarginPercent *float64 `json:"marginPercent"`
	UncostedSales string   `json:"uncostedSales"`
	UncostedLines int      `json:"uncostedLines"`
	CostedLines   int      `json:"costedLines"`
	WasteCost     string   `json:"wasteCost"`
	StaffCost     string   `json:"staffCost"`
}
type ProfitabilityReport struct {
	Summary    ProfitabilitySummary `json:"summary"`
	Products   []ProfitabilityRow   `json:"products"`
	Categories []ProfitabilityRow   `json:"categories"`
}
