package httpapi

import (
	"context"
	"net/http"
)

// Handlers injects the extracted verticals. Only cmd/api composes production adapters.
type Handlers struct {
	DeliveryCatalog interface {
		Workspace(http.ResponseWriter, *http.Request)
		Connect(http.ResponseWriter, *http.Request)
		Publish(http.ResponseWriter, *http.Request)
		Candidates(http.ResponseWriter, *http.Request)
		CandidatePage(http.ResponseWriter, *http.Request)
		PublishBatch(http.ResponseWriter, *http.Request)
		Confirm(http.ResponseWriter, *http.Request)
		LegacyConfirm(http.ResponseWriter, *http.Request)
		Providers(http.ResponseWriter, *http.Request)
		SaveProvider(http.ResponseWriter, *http.Request)
		FudiaCapabilities(http.ResponseWriter, *http.Request)
		AssessProviderDraft(http.ResponseWriter, *http.Request)
		AssessProvider(http.ResponseWriter, *http.Request)
		AssessConnection(http.ResponseWriter, *http.Request)
		SetConnectionSettings(http.ResponseWriter, *http.Request)
		ProcessStock(http.ResponseWriter, *http.Request)
		StockSummary(http.ResponseWriter, *http.Request)
		RetryStock(http.ResponseWriter, *http.Request)
		ProcessOrderProgress(http.ResponseWriter, *http.Request)
		UpdatePrice(http.ResponseWriter, *http.Request)
		UpdatePricesBatch(http.ResponseWriter, *http.Request)
		ProcessPrice(http.ResponseWriter, *http.Request)
		OrderCredential(http.ResponseWriter, *http.Request)
		OutboundCredential(http.ResponseWriter, *http.Request)
		Settlements(http.ResponseWriter, *http.Request)
		ConfirmSettlement(http.ResponseWriter, *http.Request)
		CheckVendor(http.ResponseWriter, *http.Request)
		ReceiveOrder(http.ResponseWriter, *http.Request)
		AcceptOrder(http.ResponseWriter, *http.Request)
		ReadOrder(http.ResponseWriter, *http.Request)
		CancelOrder(http.ResponseWriter, *http.Request)
		ListOrders(http.ResponseWriter, *http.Request)
		DecideOrder(http.ResponseWriter, *http.Request)
		Process(http.ResponseWriter, *http.Request)
	}
	ThirdParties interface {
		List(http.ResponseWriter, *http.Request)
		Detail(http.ResponseWriter, *http.Request)
		Save(http.ResponseWriter, *http.Request)
		Status(http.ResponseWriter, *http.Request)
		Classifications(http.ResponseWriter, *http.Request)
		SaveClassification(http.ResponseWriter, *http.Request)
		Beneficiaries(http.ResponseWriter, *http.Request)
		SupplierLookup(http.ResponseWriter, *http.Request)
	}
	Benefits interface {
		Workspace(http.ResponseWriter, *http.Request)
		Group(http.ResponseWriter, *http.Request)
		Member(http.ResponseWriter, *http.Request)
		Members(http.ResponseWriter, *http.Request)
		Preview(http.ResponseWriter, *http.Request)
		Apply(http.ResponseWriter, *http.Request)
		Void(http.ResponseWriter, *http.Request)
		Report(http.ResponseWriter, *http.Request)
		External(http.ResponseWriter, *http.Request)
	}
	Attendance interface {
		Workspace(http.ResponseWriter, *http.Request)
		Schedules(http.ResponseWriter, *http.Request)
		Employee(http.ResponseWriter, *http.Request)
		Policy(http.ResponseWriter, *http.Request)
		Schedule(http.ResponseWriter, *http.Request)
		Mark(http.ResponseWriter, *http.Request)
		Review(http.ResponseWriter, *http.Request)
		Settle(http.ResponseWriter, *http.Request)
		Holidays(http.ResponseWriter, *http.Request)
		HolidayMark(http.ResponseWriter, *http.Request)
	}
	Personnel interface {
		Workspace(http.ResponseWriter, *http.Request)
		Pay(http.ResponseWriter, *http.Request)
		Decide(http.ResponseWriter, *http.Request)
	}
	// Live devuelve el bootstrap autorizado de Firestore (GET /v1/admin/events).
	Live interface {
		Serve(http.ResponseWriter, *http.Request)
	}
	RestaurantProfile interface {
		RestaurantProfile(http.ResponseWriter, *http.Request)
		SaveRestaurantProfile(http.ResponseWriter, *http.Request)
		AuthorizeRestaurantImage(http.ResponseWriter, *http.Request)
		CompleteRestaurantImage(http.ResponseWriter, *http.Request)
		RestaurantImage(http.ResponseWriter, *http.Request)
		RestaurantBranding(http.ResponseWriter, *http.Request)
	}
	Tips interface {
		GetSettings(http.ResponseWriter, *http.Request)
		UpdateSettings(http.ResponseWriter, *http.Request)
		Workspace(http.ResponseWriter, *http.Request)
		Payout(http.ResponseWriter, *http.Request)
	}
	SpecialTaxes interface {
		List(http.ResponseWriter, *http.Request)
		CreateRate(http.ResponseWriter, *http.Request)
		UpdateRate(http.ResponseWriter, *http.Request)
		DeleteRate(http.ResponseWriter, *http.Request)
	}
	EInvoicing interface {
		Settings(http.ResponseWriter, *http.Request)
		SaveProfile(http.ResponseWriter, *http.Request)
		SaveLocation(http.ResponseWriter, *http.Request)
		SaveCredentials(http.ResponseWriter, *http.Request)
		CheckoutOptions(http.ResponseWriter, *http.Request)
		File(http.ResponseWriter, *http.Request)
		List(http.ResponseWriter, *http.Request)
		Get(http.ResponseWriter, *http.Request)
		Retry(http.ResponseWriter, *http.Request)
		WorkerAuth(http.Handler) http.Handler
		ProcessDocument(http.ResponseWriter, *http.Request)
		Sweep(http.ResponseWriter, *http.Request)
	}
	Notices interface {
		Feed(http.ResponseWriter, *http.Request)
		MarkRead(http.ResponseWriter, *http.Request)
		MarkAllRead(http.ResponseWriter, *http.Request)
		ClaimCustomer(http.ResponseWriter, *http.Request)
		MarkCustomerDispatched(http.ResponseWriter, *http.Request)
	}
	// Delivery Fudia: centrales y activación por empresa (plataforma), enlace por local, despacho y Concierge.
	Delivery interface {
		ListPartners(http.ResponseWriter, *http.Request)
		CreatePartner(http.ResponseWriter, *http.Request)
		UpdatePartner(http.ResponseWriter, *http.Request)
		ReorderPartners(http.ResponseWriter, *http.Request)
		OrganizationDelivery(http.ResponseWriter, *http.Request)
		SetOrganizationDelivery(http.ResponseWriter, *http.Request)
		DeliveryLink(http.ResponseWriter, *http.Request)
		RotateDeliveryLink(http.ResponseWriter, *http.Request)
		OrderDispatch(http.ResponseWriter, *http.Request)
		RetryDispatch(http.ResponseWriter, *http.Request)
		UseOwnDelivery(http.ResponseWriter, *http.Request)
		// Operadores de la central (Plataforma) y su acceso al panel.
		ListOperators(http.ResponseWriter, *http.Request)
		CreateOperator(http.ResponseWriter, *http.Request)
		UpdateOperator(http.ResponseWriter, *http.Request)
		ResetOperatorPassword(http.ResponseWriter, *http.Request)
		OperatorAuth(http.Handler) http.Handler
		OperatorReady(http.Handler) http.Handler
		PartnerLogin(http.ResponseWriter, *http.Request)
		PartnerLogout(http.ResponseWriter, *http.Request)
		PartnerSession(http.ResponseWriter, *http.Request)
		PartnerEvents(http.ResponseWriter, *http.Request)
		PartnerPassword(http.ResponseWriter, *http.Request)
		// Panel web de la central: pedidos, acciones y ubicación (con sesión del operador).
		Panel(http.ResponseWriter, *http.Request)
		PanelAction(http.ResponseWriter, *http.Request)
		PanelCourier(http.ResponseWriter, *http.Request)
		DeliveryBoard(http.ResponseWriter, *http.Request)
		LocationPartners(http.ResponseWriter, *http.Request)
		LocationFailedDeliveries(http.ResponseWriter, *http.Request)
		Courier(http.ResponseWriter, *http.Request)
		CourierEvents(http.ResponseWriter, *http.Request)
		CourierAction(http.ResponseWriter, *http.Request)
		CourierLocation(http.ResponseWriter, *http.Request)
		ClaimMessages(http.ResponseWriter, *http.Request)
		MarkMessageDispatched(http.ResponseWriter, *http.Request)
		PartnerAction(http.ResponseWriter, *http.Request)
	}
	// Fudia Pay: dispositivos de pago vinculados por QR y pagos detectados de
	// Yape y Plin que Caja revisa y confirma. El dispositivo entra con su
	// credencial propia y revocable.
	PayDetect interface {
		CreatePairing(http.ResponseWriter, *http.Request)
		PairingStatus(http.ResponseWriter, *http.Request)
		ScanPairing(http.ResponseWriter, *http.Request)
		RegisterPush(http.ResponseWriter, *http.Request)
		WakeDevices(http.ResponseWriter, *http.Request)
		Devices(http.ResponseWriter, *http.Request)
		RevokeDevice(http.ResponseWriter, *http.Request)
		Pair(http.ResponseWriter, *http.Request)
		Notifications(http.ResponseWriter, *http.Request)
		AssociateNotification(http.ResponseWriter, *http.Request)
		DismissNotification(http.ResponseWriter, *http.Request)
		Notification(http.ResponseWriter, *http.Request)
		DeviceAuth(http.Handler) http.Handler
		DeviceSession(http.ResponseWriter, *http.Request)
		Report(http.ResponseWriter, *http.Request)
	}
	Concierge              ConciergeHandler
	ConciergeUsage         ConciergeUsageHandler
	Platform               PlatformHandler
	Subscriptions          SubscriptionsHandler
	Organizations          OrganizationsHandler
	Cash                   CashHandler
	Payments               PaymentsHandler
	Orders                 OrdersHandler
	Purchasing             PurchasingHandler
	InventoryStock         InventoryStockHandler
	MenuCatalog            MenuCatalogHandler
	Modules                ModulesHandler
	Expenses               ExpensesHandler
	Reporting              ReportingHandler
	Reservations           ReservationsHandler
	Floor                  FloorHandler
	PaymentMethods         PaymentMethodsHandler
	IdentityAdministration IdentityAdministrationHandler
	Identity               IdentityHandler
	Mailing                MailingHandler
	Customers              CustomerHandler
	InventoryUnits         UnitHandler
}
type IdentityHandler interface {
	Login(http.ResponseWriter, *http.Request)
	Logout(http.ResponseWriter, *http.Request)
	Auth(http.Handler) http.Handler
	RequirePermission(string, http.Handler) http.Handler
	RequireAnyPermission([]string, http.Handler) http.Handler
	// RequireLocationPermission also demands the permission in the local named by the path value.
	RequireLocationPermission(string, string, http.Handler) http.Handler
}
type CustomerHandler interface {
	List(http.ResponseWriter, *http.Request)
	Get(http.ResponseWriter, *http.Request)
	Create(http.ResponseWriter, *http.Request)
	Update(http.ResponseWriter, *http.Request)
	SetActive(http.ResponseWriter, *http.Request)
}
type UnitHandler interface {
	List(http.ResponseWriter, *http.Request)
	Create(http.ResponseWriter, *http.Request)
}

func (a *API) login(w http.ResponseWriter, r *http.Request)  { a.handlers.Identity.Login(w, r) }
func (a *API) logout(w http.ResponseWriter, r *http.Request) { a.handlers.Identity.Logout(w, r) }
func (a *API) auth(next http.Handler) http.Handler           { return a.handlers.Identity.Auth(next) }
func (a *API) requirePermission(permission string, next http.Handler) http.Handler {
	return a.handlers.Identity.RequirePermission(permission, next)
}
func (a *API) requireAnyPermission(permissions []string, next http.Handler) http.Handler {
	return a.handlers.Identity.RequireAnyPermission(permissions, next)
}
func (a *API) listCustomers(w http.ResponseWriter, r *http.Request) { a.handlers.Customers.List(w, r) }
func (a *API) getCustomer(w http.ResponseWriter, r *http.Request)   { a.handlers.Customers.Get(w, r) }
func (a *API) createCustomer(w http.ResponseWriter, r *http.Request) {
	a.handlers.Customers.Create(w, r)
}
func (a *API) updateCustomer(w http.ResponseWriter, r *http.Request) {
	a.handlers.Customers.Update(w, r)
}
func (a *API) updateCustomerStatus(w http.ResponseWriter, r *http.Request) {
	a.handlers.Customers.SetActive(w, r)
}
func (a *API) listInventoryUnits(w http.ResponseWriter, r *http.Request) {
	a.handlers.InventoryUnits.List(w, r)
}
func (a *API) createInventoryUnit(w http.ResponseWriter, r *http.Request) {
	a.handlers.InventoryUnits.Create(w, r)
}

type InventoryStockHandler interface {
	CreateInventoryTransfer(http.ResponseWriter, *http.Request)
	ListInventoryTransfers(http.ResponseWriter, *http.Request)
	CreatePurchaseInventoryItem(http.ResponseWriter, *http.Request)
	ListLinkableProducts(http.ResponseWriter, *http.Request)
	ListInventory(http.ResponseWriter, *http.Request)
	ListInventoryProducts(http.ResponseWriter, *http.Request)
	ListPurchaseInventoryItems(http.ResponseWriter, *http.Request)
	ListInventoryMovements(http.ResponseWriter, *http.Request)
	CreateInventoryEntry(http.ResponseWriter, *http.Request)
	ListInventoryAdjustmentReasons(http.ResponseWriter, *http.Request)
	CreateInventoryAdjustment(http.ResponseWriter, *http.Request)
	CreateInventoryCombination(http.ResponseWriter, *http.Request)
	SavePurchasePresentation(http.ResponseWriter, *http.Request)
	UpdateInventoryLocationSettings(http.ResponseWriter, *http.Request)
	ListInventoryCombinations(http.ResponseWriter, *http.Request)
	GetInventoryItem(http.ResponseWriter, *http.Request)
	PreviewInventoryUnitChange(http.ResponseWriter, *http.Request)
	UpdateInventoryItemStatus(http.ResponseWriter, *http.Request)
	ListAssignableItems(http.ResponseWriter, *http.Request)
	AssignInventoryItem(http.ResponseWriter, *http.Request)
	ListPreparationRecipes(http.ResponseWriter, *http.Request)
	ListPreparations(http.ResponseWriter, *http.Request)
	CreatePreparation(http.ResponseWriter, *http.Request)
	ClosePreparation(http.ResponseWriter, *http.Request)
	VoidPreparation(http.ResponseWriter, *http.Request)
}
type PurchasingHandler interface {
	ListSuppliers(http.ResponseWriter, *http.Request)
	ListPurchaseOrders(http.ResponseWriter, *http.Request)
	ListPurchaseReceipts(http.ResponseWriter, *http.Request)
	GetPurchaseOrder(http.ResponseWriter, *http.Request)
	GetPurchaseReceipt(http.ResponseWriter, *http.Request)
	CreateSupplier(http.ResponseWriter, *http.Request)
	UpdateSupplier(http.ResponseWriter, *http.Request)
	CreatePurchaseOrder(http.ResponseWriter, *http.Request)
	UpdatePurchaseOrder(http.ResponseWriter, *http.Request)
	ReceivePurchaseOrder(http.ResponseWriter, *http.Request)
	CreatePurchaseReturn(http.ResponseWriter, *http.Request)
	UpdateSupplierStatus(http.ResponseWriter, *http.Request)
	UpdatePurchaseOrderStatus(http.ResponseWriter, *http.Request)
	ApprovePurchaseOrder(http.ResponseWriter, *http.Request)
}
type OrdersHandler interface {
	CompletePaidOrder(http.ResponseWriter, *http.Request)
	SendOrder(http.ResponseWriter, *http.Request)
	ListKitchenTickets(http.ResponseWriter, *http.Request)
	UpdateKitchenTicketStatus(http.ResponseWriter, *http.Request)
	UpdateKitchenItemStatus(http.ResponseWriter, *http.Request)
	ListOrders(http.ResponseWriter, *http.Request)
	GetOrdersFloor(http.ResponseWriter, *http.Request)
	GetOrder(http.ResponseWriter, *http.Request)
	CloseOrderBill(http.ResponseWriter, *http.Request)
	TransferOrderTable(http.ResponseWriter, *http.Request)
	DeliverOrderServiceItem(http.ResponseWriter, *http.Request)
	CancelOrderItem(http.ResponseWriter, *http.Request)
	CreateOrder(http.ResponseWriter, *http.Request)
	UpdateOrder(http.ResponseWriter, *http.Request)
	UpdateOrderStatus(http.ResponseWriter, *http.Request)
	AppendOrderItems(http.ResponseWriter, *http.Request)
}
type PaymentsHandler interface {
	CreatePaymentWithBenefit(http.ResponseWriter, *http.Request)
	RequireCollection(http.Handler) http.Handler
	RequireCollectionRead(http.Handler) http.Handler
	CollectionAccess(http.ResponseWriter, *http.Request)
	CreatePayment(http.ResponseWriter, *http.Request)
	RefundPayment(http.ResponseWriter, *http.Request)
	CreatePaymentBatch(http.ResponseWriter, *http.Request)
	ListPOSOrders(http.ResponseWriter, *http.Request)
	GetPOSOrder(http.ResponseWriter, *http.Request)
	ChargeDeposit(http.ResponseWriter, *http.Request)
	RefundDeposit(http.ResponseWriter, *http.Request)
}
type CashHandler interface {
	CreateCashRegister(http.ResponseWriter, *http.Request)
	UpdateCashRegister(http.ResponseWriter, *http.Request)
	UpdateCashRegisterStatus(http.ResponseWriter, *http.Request)
	OpenCashShift(http.ResponseWriter, *http.Request)
	CreateCashMovement(http.ResponseWriter, *http.Request)
	ListCashExpenseCategories(http.ResponseWriter, *http.Request)
	CloseCashShift(http.ResponseWriter, *http.Request)
	AssignCashShiftUser(http.ResponseWriter, *http.Request)
	CreateCashOperation(http.ResponseWriter, *http.Request)
	ListCashRegisters(http.ResponseWriter, *http.Request)
	GetCurrentCashShift(http.ResponseWriter, *http.Request)
	ListCashShifts(http.ResponseWriter, *http.Request)
	GetCashShift(http.ResponseWriter, *http.Request)
	GetCashShiftReport(http.ResponseWriter, *http.Request)
	ListCashUserOptions(http.ResponseWriter, *http.Request)
	ListCashShiftUsers(http.ResponseWriter, *http.Request)
	UnassignCashShiftUser(http.ResponseWriter, *http.Request)
}
type OrganizationsHandler interface {
	GeographicAreas(http.ResponseWriter, *http.Request)
	UpdateOrganization(http.ResponseWriter, *http.Request)
	CreateLocation(http.ResponseWriter, *http.Request)
	UpdateLocation(http.ResponseWriter, *http.Request)
	CreateExchangeRate(http.ResponseWriter, *http.Request)
	UpdateOrgSettings(http.ResponseWriter, *http.Request)
	UpdateRestaurantSetup(http.ResponseWriter, *http.Request)
	CreateFiscalProfile(http.ResponseWriter, *http.Request)
	UpdateFiscalProfile(http.ResponseWriter, *http.Request)
	GetOrganization(http.ResponseWriter, *http.Request)
	GetOrgSettings(http.ResponseWriter, *http.Request)
	GetRestaurantSetup(http.ResponseWriter, *http.Request)
	CompleteRestaurantSetup(http.ResponseWriter, *http.Request)
	DeactivateLocation(http.ResponseWriter, *http.Request)
	DeactivateFiscalProfile(http.ResponseWriter, *http.Request)
	DeleteExchangeRate(http.ResponseWriter, *http.Request)
	GetPlatformOnboardingCatalogs(http.ResponseWriter, *http.Request)
	ListLocations(http.ResponseWriter, *http.Request)
	ListFiscalProfiles(http.ResponseWriter, *http.Request)
	ListExchangeRates(http.ResponseWriter, *http.Request)
}
type SubscriptionsHandler interface {
	CreateSubscriptionPlan(http.ResponseWriter, *http.Request)
	UpdateSubscriptionPlan(http.ResponseWriter, *http.Request)
	UpdateOrganizationSubscription(http.ResponseWriter, *http.Request)
	RecordSubscriptionPayment(http.ResponseWriter, *http.Request)
	ListSubscriptionPlans(http.ResponseWriter, *http.Request)
	ListAvailableSubscriptionPlans(http.ResponseWriter, *http.Request)
	GetOrganizationSubscription(http.ResponseWriter, *http.Request)
}
type PlatformHandler interface {
	LinkWhatsApp(http.ResponseWriter, *http.Request)
	WhatsAppLinkStatus(http.ResponseWriter, *http.Request)
	WhatsAppConnectionEvent(http.ResponseWriter, *http.Request)
	WhatsAppHistory(http.ResponseWriter, *http.Request)
	WhatsAppRoutes(http.ResponseWriter, *http.Request)
	RegisterLegacyRoute(http.ResponseWriter, *http.Request)
	Authorize(context.Context, string) error
	OnboardTenant(http.ResponseWriter, *http.Request)
	ListPlatformOrganizations(http.ResponseWriter, *http.Request)
	GetPlatformOrganization(http.ResponseWriter, *http.Request)
	ListPlatformWhatsAppChannels(http.ResponseWriter, *http.Request)
	CreatePlatformWhatsAppChannel(http.ResponseWriter, *http.Request)
	UpdatePlatformWhatsAppChannel(http.ResponseWriter, *http.Request)
}
type MailingHandler interface {
	Settings(http.ResponseWriter, *http.Request)
	SetActive(http.ResponseWriter, *http.Request)
	Messages(http.ResponseWriter, *http.Request)
}
type ConciergeUsageHandler interface {
	OpenConciergeConversation(http.ResponseWriter, *http.Request)
	ReportConciergeUsage(http.ResponseWriter, *http.Request)
	GetConciergeUsageSettings(http.ResponseWriter, *http.Request)
	UpdateConciergeUsageSettings(http.ResponseWriter, *http.Request)
	ListConciergeUsage(http.ResponseWriter, *http.Request)
	GetOrganizationConciergeUsage(http.ResponseWriter, *http.Request)
	UpdateOrganizationConciergeLimit(http.ResponseWriter, *http.Request)
}
type ConciergeHandler interface {
	ReservationOptions(http.ResponseWriter, *http.Request)
	ReservationAvailability(http.ResponseWriter, *http.Request)
	RequestReservation(http.ResponseWriter, *http.Request)
	MenuEvents(http.ResponseWriter, *http.Request)
	Restaurants(http.ResponseWriter, *http.Request)
	RestaurantContext(http.ResponseWriter, *http.Request)
	ServiceAuth(http.Handler) http.Handler
	CreateConciergeOrder(http.ResponseWriter, *http.Request)
	RequestConciergeBill(http.ResponseWriter, *http.Request)
	RequestConciergeHandoff(http.ResponseWriter, *http.Request)
	GetConciergeHandoffStatus(http.ResponseWriter, *http.Request)
	ListOperationalConciergeHandoffs(http.ResponseWriter, *http.Request)
	ResolveOperationalConciergeHandoff(http.ResponseWriter, *http.Request)
	GetConciergeSettings(http.ResponseWriter, *http.Request)
	ListConciergeMenu(http.ResponseWriter, *http.Request)
	GetConciergeCombo(http.ResponseWriter, *http.Request)
	GetConciergeProductModifiers(http.ResponseWriter, *http.Request)
	GetConciergeDeliveryOptions(http.ResponseWriter, *http.Request)
	QuoteConciergeDelivery(http.ResponseWriter, *http.Request)
	CreateConciergeDeliveryOrder(http.ResponseWriter, *http.Request)
	GetConciergeCustomer(http.ResponseWriter, *http.Request)
	RecordConciergeMarketingConsent(http.ResponseWriter, *http.Request)
	GetConciergeOrderStatus(http.ResponseWriter, *http.Request)
	GetConciergeDeliveryFees(http.ResponseWriter, *http.Request)
	SaveConciergeDeliveryFees(http.ResponseWriter, *http.Request)
	QuoteAdminDelivery(http.ResponseWriter, *http.Request)
}
