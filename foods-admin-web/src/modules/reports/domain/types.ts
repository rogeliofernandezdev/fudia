export type ReportKey =
  | "profitability"
  | "sales"
  | "products"
  | "waiters"
  | "cash"
  | "cancellations"
  | "inventory"
  | "customers_fiscal";

export type ReportChannelFilter = "" | "salon" | "recojo" | "delivery";

export interface ReportChannelOption {value: Exclude<ReportChannelFilter, "">; label: string}

export interface ReportMeta {
  channelOptions: ReportChannelOption[];
  reportKey: ReportKey;
  from: string;
  to: string;
  channel?: string;
  timezone: string;
  country: string;
  currency: string;
  currencySymbol: string;
  currencyPosition: string;
  currencyDecimals: number;
  organizationName: string;
  locationName: string;
  generatedAt: string;
}

export interface SalesReportSummary {
  salesNet: string;
  grossCollected: string;
  refundsTotal: string;
  tipsTotal: string;
  deliveryFees: string;
  paidOrders: number;
  averageTicket: string;
}

export interface SalesDayRow {
  date: string;
  orders: number;
  grossCollected: string;
  refunds: string;
  salesNet: string;
  tips: string;
  averageTicket: string;
}

export interface SalesChannelRow {
  value: string;
  label: string;
  orders: number;
  salesNet: string;
  averageTicket: string;
  sharePercent: number;
}

export interface SalesPaymentMethodRow {
  code: string;
  name: string;
  affectsCash: boolean;
  transactions: number;
  grossCollected: string;
  refunds: string;
  netAmount: string;
  tips: string;
  sharePercent: number;
}

export interface SalesReport {
  summary: SalesReportSummary;
  byDay: SalesDayRow[];
  byChannel: SalesChannelRow[];
  byPaymentMethod: SalesPaymentMethodRow[];
}

export interface ProductsReportSummary {
  totalUnits: string;
  totalRevenue: string;
  distinctProducts: number;
  distinctCategories: number;
}

export interface ProductRankingRow {
  productId: string;
  name: string;
  categoryName: string;
  quantity: string;
  revenue: string;
  orders: number;
  averagePrice: string;
  sharePercent: number;
}

export interface CategoryRankingRow {
  categoryName: string;
  productsCount: number;
  quantity: string;
  revenue: string;
  sharePercent: number;
}

export interface ProductsReport {
  summary: ProductsReportSummary;
  products: ProductRankingRow[];
  categories: CategoryRankingRow[];
}

export interface WaitersReportSummary {
  totalSales: string;
  totalOrders: number;
  totalTips: string;
  activeStaff: number;
  averageTicket: string;
}

export interface WaiterPerformanceRow {
  userId: string;
  name: string;
  orders: number;
  salesNet: string;
  averageTicket: string;
  tips: string;
  cancelledOrders: number;
  sharePercent: number;
}

export interface WaitersReport {
  summary: WaitersReportSummary;
  items: WaiterPerformanceRow[];
}

export interface CashReportSummary {
  shiftsCount: number;
  openShifts: number;
  closedShifts: number;
  openingTotal: string;
  expectedTotal: string | null;
  countedTotal: string;
  varianceTotal: string | null;
  expensesTotal: string;
  expensesCount: number;
  cashExpectedVisible: boolean;
  expensesAvailable: boolean;
}

export interface CashShiftReportRow {
  id: string;
  registerName: string;
  openedByName: string;
  closedByName: string;
  businessDate: string;
  status: string;
  openingAmount: string;
  incomeAmount: string;
  expenseAmount: string;
  expectedAmount: string | null;
  countedAmount: string | null;
  varianceAmount: string | null;
  openedAt: string;
  closedAt: string;
}

export interface ExpenseCategoryRow {
  categoryName: string;
  count: number;
  total: string;
  sharePercent: number;
}

export interface ExpenseReportRow {
  id: string;
  businessDate: string;
  categoryName: string;
  description: string;
  paymentMethodName: string;
  createdByName: string;
  amount: string;
}

export interface CashReport {
  summary: CashReportSummary;
  shifts: CashShiftReportRow[];
  expensesByCategory: ExpenseCategoryRow[];
  expenses: ExpenseReportRow[];
}

export interface CancellationsReportSummary {
  cancelledOrdersCount: number;
  cancelledOrdersTotal: string;
  refundsCount: number;
  refundsTotal: string;
  voidedExpensesCount: number;
  voidedExpensesTotal: string;
  expensesAvailable: boolean;
}

export interface CancelledOrderRow {
  id: string;
  orderCode: string;
  channel: string;
  channelLabel: string;
  customerName: string;
  tableName: string;
  waiterName: string;
  total: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentRefundRow {
  id: string;
  orderCode: string;
  methodName: string;
  amount: string;
  reason: string;
  note: string;
  createdByName: string;
  createdAt: string;
}

export interface VoidedExpenseRow {
  id: string;
  businessDate: string;
  categoryName: string;
  description: string;
  amount: string;
  voidReason: string;
  voidedByName: string;
  voidedAt: string;
}

export interface CancellationsReport {
  summary: CancellationsReportSummary;
  cancelledOrders: CancelledOrderRow[];
  refunds: PaymentRefundRow[];
  voidedExpenses: VoidedExpenseRow[];
}

export interface InventoryReportSummary {
  inventoryAvailable: boolean;
  purchasesAvailable: boolean;
  stockItemsCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  stockValuation: string;
  wasteCount: number;
  wasteValue: string;
  kitchenWastePortions?: number;
  kitchenWasteValue?: string;
  kitchenStaffPortions?: number;
  kitchenStaffValue?: string;
  purchasesCount: number;
  purchasesTotal: string;
}

export interface KitchenLossRow {
  productId: string;
  productName: string;
  batchesCount: number;
  preparedPortions: number;
  soldPortions: number;
  wastePortions: number;
  wasteValue: string;
  staffPortions: number;
  staffValue: string;
  totalLossValue: string;
}

export interface StockValuationRow {
  itemId: string;
  name: string;
  unitName: string;
  quantity: string;
  minimumStock: string;
  averageUnitCost: string;
  totalValue: string;
  status: string;
}

export interface StockAdjustmentRow {
  id: string;
  itemName: string;
  unitName: string;
  movementType: string;
  reasonLabel: string;
  quantityDelta: string;
  valueDelta: string;
  observation: string;
  createdByName: string;
  createdAt: string;
}

export interface SupplierPurchaseRow {
  supplierName: string;
  ordersCount: number;
  receivedCount: number;
  totalAmount: string;
  sharePercent: number;
}

export interface PurchaseOrderReportRow {
  id: string;
  supplierName: string;
  status: string;
  itemCount: number;
  total: string;
  createdAt: string;
  expectedAt: string;
}

export interface InventoryReport {
  summary: InventoryReportSummary;
  valuation: StockValuationRow[];
  adjustments: StockAdjustmentRow[];
  kitchenLosses?: KitchenLossRow[];
  purchasesBySupplier: SupplierPurchaseRow[];
  purchases: PurchaseOrderReportRow[];
}

export interface CustomersFiscalSummary {
  customersAvailable: boolean;
  fiscalAvailable: boolean;
  activeCustomersInPeriod: number;
  repeatCustomersInPeriod: number;
  identifiedSalesTotal: string;
  fiscalCount: number;
  invoicesCount: number;
  receiptsCount: number;
  fiscalNetTotal: string;
  fiscalTaxTotal: string;
  fiscalGrandTotal: string;
}

export interface TopCustomerRow {
  customerId: string;
  displayName: string;
  documentLabel: string;
  segment: string;
  ordersInRange: number;
  spentInRange: string;
  averageTicket: string;
  totalVisits: number;
  lastOrderAt: string;
}

export interface FiscalTypeRow {
  documentType: string;
  label: string;
  count: number;
  acceptedCount: number;
  pendingOrErrorCount: number;
  netTotal: string;
  taxTotal: string;
  total: string;
}

export interface FiscalDocumentReportRow {
  id: string;
  documentType: string;
  documentLabel: string;
  fullNumber: string;
  issueDate: string;
  orderCode: string;
  customerName: string;
  customerDocument: string;
  netTotal: string;
  taxTotal: string;
  total: string;
  status: string;
}

export interface CustomersFiscalReport {
  summary: CustomersFiscalSummary;
  topCustomers: TopCustomerRow[];
  fiscalByType: FiscalTypeRow[];
  fiscalDocuments: FiscalDocumentReportRow[];
}

export interface ReportEnvelope {
  profitability?: ProfitabilityReport;
  meta: ReportMeta;
  sales?: SalesReport;
  products?: ProductsReport;
  waiters?: WaitersReport;
  cash?: CashReport;
  cancellations?: CancellationsReport;
  inventory?: InventoryReport;
  customersFiscal?: CustomersFiscalReport;
}

export interface ProfitabilityRow {
  name: string;
  categoryName: string;
  quantity: string;
  salesNet: string;
  refunds: string;
  costedSales: string;
  recordedCost: string;
  grossMargin: string | null;
  marginPercent: number | null;
  uncostedSales: string;
  uncostedLines: number;
}
export interface ProfitabilityReport {
  summary: Omit<ProfitabilityRow, "name" | "categoryName" | "quantity"> & {productCount: number; costedLines: number; wasteCost: string; staffCost: string; courtesyCost?: string};
  products: ProfitabilityRow[];
  categories: ProfitabilityRow[];
}
