package main

import (
	attendanceapp "github.com/foods-platform/foods-backend/internal/modules/attendance/application"
	attendancepg "github.com/foods-platform/foods-backend/internal/modules/attendance/infrastructure/postgres"
	attendancehttp "github.com/foods-platform/foods-backend/internal/modules/attendance/transport/http"
	auditpg "github.com/foods-platform/foods-backend/internal/modules/audit/infrastructure/postgres"
	billingapp "github.com/foods-platform/foods-backend/internal/modules/billing/application"
	billingpg "github.com/foods-platform/foods-backend/internal/modules/billing/infrastructure/postgres"
	billinghttp "github.com/foods-platform/foods-backend/internal/modules/billing/transport/http"
	conciergeapp "github.com/foods-platform/foods-backend/internal/modules/concierge/application"
	conciergepg "github.com/foods-platform/foods-backend/internal/modules/concierge/infrastructure/postgres"
	conciergehttp "github.com/foods-platform/foods-backend/internal/modules/concierge/transport/http"
	deliveryapp "github.com/foods-platform/foods-backend/internal/modules/delivery/application"
	deliverypg "github.com/foods-platform/foods-backend/internal/modules/delivery/infrastructure/postgres"
	deliveryhttp "github.com/foods-platform/foods-backend/internal/modules/delivery/transport/http"
	mailingapp "github.com/foods-platform/foods-backend/internal/modules/mailing/application"
	mailingpg "github.com/foods-platform/foods-backend/internal/modules/mailing/infrastructure/postgres"
	mailingsender "github.com/foods-platform/foods-backend/internal/modules/mailing/providers/sender"
	mailinghttp "github.com/foods-platform/foods-backend/internal/modules/mailing/transport/http"
	menuapp "github.com/foods-platform/foods-backend/internal/modules/menu/application"
	menufiles "github.com/foods-platform/foods-backend/internal/modules/menu/infrastructure/files"
	menugcs "github.com/foods-platform/foods-backend/internal/modules/menu/infrastructure/gcs"
	menupg "github.com/foods-platform/foods-backend/internal/modules/menu/infrastructure/postgres"
	menuhttp "github.com/foods-platform/foods-backend/internal/modules/menu/transport/http"
	noticeapp "github.com/foods-platform/foods-backend/internal/modules/notifications/application"
	noticepg "github.com/foods-platform/foods-backend/internal/modules/notifications/infrastructure/postgres"
	noticehttp "github.com/foods-platform/foods-backend/internal/modules/notifications/transport/http"
	orderapp "github.com/foods-platform/foods-backend/internal/modules/orders/application"
	orderpg "github.com/foods-platform/foods-backend/internal/modules/orders/infrastructure/postgres"
	orderhttp "github.com/foods-platform/foods-backend/internal/modules/orders/transport/http"
	orgapp "github.com/foods-platform/foods-backend/internal/modules/organizations/application"
	orgpg "github.com/foods-platform/foods-backend/internal/modules/organizations/infrastructure/postgres"
	orghttp "github.com/foods-platform/foods-backend/internal/modules/organizations/transport/http"
	paydetectapp "github.com/foods-platform/foods-backend/internal/modules/paydetect/application"
	paydetectpg "github.com/foods-platform/foods-backend/internal/modules/paydetect/infrastructure/postgres"
	paydetectfcm "github.com/foods-platform/foods-backend/internal/modules/paydetect/providers/fcm"
	paydetecthttp "github.com/foods-platform/foods-backend/internal/modules/paydetect/transport/http"
	platformapp "github.com/foods-platform/foods-backend/internal/modules/platformadmin/application"
	platformdiag "github.com/foods-platform/foods-backend/internal/modules/platformadmin/infrastructure/diagnostics"
	platformpg "github.com/foods-platform/foods-backend/internal/modules/platformadmin/infrastructure/postgres"
	platformwhatsapp "github.com/foods-platform/foods-backend/internal/modules/platformadmin/providers/concierge"
	platformhttp "github.com/foods-platform/foods-backend/internal/modules/platformadmin/transport/http"
	purchaseapp "github.com/foods-platform/foods-backend/internal/modules/purchasing/application"
	purchasepg "github.com/foods-platform/foods-backend/internal/modules/purchasing/infrastructure/postgres"
	purchasehttp "github.com/foods-platform/foods-backend/internal/modules/purchasing/transport/http"
	reportapp "github.com/foods-platform/foods-backend/internal/modules/reporting/application"
	reportpg "github.com/foods-platform/foods-backend/internal/modules/reporting/infrastructure/postgres"
	reporthttp "github.com/foods-platform/foods-backend/internal/modules/reporting/transport/http"
	serviceapp "github.com/foods-platform/foods-backend/internal/modules/service/application"
	servicepg "github.com/foods-platform/foods-backend/internal/modules/service/infrastructure/postgres"
	servicehttp "github.com/foods-platform/foods-backend/internal/modules/service/transport/http"
	subscriptionapp "github.com/foods-platform/foods-backend/internal/modules/subscriptions/application"
	subscriptionpg "github.com/foods-platform/foods-backend/internal/modules/subscriptions/infrastructure/postgres"
	subscriptionhttp "github.com/foods-platform/foods-backend/internal/modules/subscriptions/transport/http"
	thirdpartyapp "github.com/foods-platform/foods-backend/internal/modules/thirdparties/application"
	thirdpartypg "github.com/foods-platform/foods-backend/internal/modules/thirdparties/infrastructure/postgres"
	thirdpartyhttp "github.com/foods-platform/foods-backend/internal/modules/thirdparties/transport/http"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/foods-platform/foods-backend/internal/platform/observability"
	"github.com/foods-platform/foods-backend/internal/platform/ratelimit"
	"github.com/foods-platform/foods-backend/internal/platform/realtime"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	httpapi "github.com/foods-platform/foods-backend/internal/transport/httpapi"

	"context"
	"fmt"
	customerapp "github.com/foods-platform/foods-backend/internal/modules/customers/application"
	customerpg "github.com/foods-platform/foods-backend/internal/modules/customers/infrastructure/postgres"
	customerhttp "github.com/foods-platform/foods-backend/internal/modules/customers/transport/http"
	identityapp "github.com/foods-platform/foods-backend/internal/modules/identity/application"
	"github.com/foods-platform/foods-backend/internal/modules/identity/infrastructure/credentials"
	identitypg "github.com/foods-platform/foods-backend/internal/modules/identity/infrastructure/postgres"
	identityhttp "github.com/foods-platform/foods-backend/internal/modules/identity/transport/http"
	inventoryapp "github.com/foods-platform/foods-backend/internal/modules/inventory/application"
	inventorypg "github.com/foods-platform/foods-backend/internal/modules/inventory/infrastructure/postgres"
	inventoryhttp "github.com/foods-platform/foods-backend/internal/modules/inventory/transport/http"
	"github.com/jackc/pgx/v5/pgxpool"
	"log/slog"
	"os"
	"strings"
)

// orderHandoff pasa a «en camino» el pedido que recogió una central de Delivery Fudia.
type orderHandoff struct{ orders *orderapp.Orders }

func (h orderHandoff) MarkOnTheWay(ctx context.Context, s requestscope.Scope, orderID string) error {
	return h.orders.MarkDeliveryOnTheWayInTransaction(ctx, s, orderID)
}

func (h orderHandoff) MarkDelivered(ctx context.Context, s requestscope.Scope, orderID string) error {
	return h.orders.MarkDeliveryDeliveredInTransaction(ctx, s, orderID)
}

func (h orderHandoff) RequestCustomerContact(ctx context.Context, s requestscope.Scope, orderID string) error {
	return h.orders.RequestDeliveryContactInTransaction(ctx, s, orderID)
}

func (h orderHandoff) ReleaseDeliveryFee(ctx context.Context, s requestscope.Scope, orderID string) error {
	return h.orders.ReleaseDeliveryFeeInTransaction(ctx, s, orderID)
}

func (h orderHandoff) RestoreDeliveryFee(ctx context.Context, s requestscope.Scope, orderID string, fee float64) error {
	return h.orders.RestoreDeliveryFeeInTransaction(ctx, s, orderID, fee)
}

// newAPI compone el API y devuelve el despachador de Delivery Fudia, cuyo
// barrido periódico avanza la cascada de centrales.
// reservationMaintenance vence reservas (Reservas) y retiene sus garantías (Caja).
type reservationMaintenance struct {
	*serviceapp.Reservations
	deposits *billingapp.Payments
}

func (m reservationMaintenance) RetainForfeitedDeposits(ctx context.Context) (int, error) {
	return m.deposits.RetainForfeitedDeposits(ctx)
}

func newAPI(db, reportDB *pgxpool.Pool, images *menuapp.ProductImages, live realtime.Events, payPush paydetectapp.Pusher) (*httpapi.API, *deliveryMaintenance, reservationMaintenance, mailingMaintenance) {
	// Composition is the only layer that knows concrete PostgreSQL adapters.
	// A single unit of work and shared stateless adapters preserve transactions
	// across Orders, Inventory, Billing and tenant onboarding.
	work := database.NewUnitOfWork(db)
	audit := auditpg.New(db)
	inventoryRepo := inventorypg.NewStock(db)
	stock := inventoryapp.NewStock(inventoryRepo, work, audit)
	menu := menuapp.NewCatalog(menupg.NewCatalog(db), work, audit, menufiles.Images{Directory: "./uploads/products"}).WithProductImages(images)
	menu.WithRecipeUnits(inventoryapp.NewRecipeUnits(inventoryRepo))
	stock.WithProductNames(menu)
	identityService := identityapp.New(identitypg.New(db), credentials.Credentials{})
	if live.Projector != nil {
		live.Projector.Authorize = func(ctx context.Context, hash []byte, expected requestscope.Scope) (context.Context, error) {
			current, access, err := identityService.AuthenticateHash(ctx, hash)
			if err != nil {
				return nil, err
			}
			if current.UserID != expected.UserID || current.OrganizationID != expected.OrganizationID || current.LocationID != expected.LocationID {
				return nil, apperror.New(apperror.Unauthenticated, "live_scope_changed", "El contexto de la sesión cambió.")
			}
			return identityapp.WithAccess(requestscope.With(ctx, current), current, access), nil
		}
	}
	notices := noticeapp.New(noticepg.New(db), identityService)
	orders := orderapp.New(orderpg.New(db), work, audit, stock).WithNotices(notices)
	orders.WithReservations(serviceapp.NewTableReservations(servicepg.NewReservations(db), audit))
	deliveryRepo := deliverypg.New(db)
	dispatcher := deliveryapp.NewDispatcher(deliveryRepo, work).WithNotices(notices).WithHandoff(orderHandoff{orders}).WithPanel(deliveryRepo)
	orders.WithDispatch(dispatcher)
	operators := deliveryapp.NewOperators(deliveryRepo, work, credentials.Credentials{})
	if live.Projector != nil {
		live.Projector.AuthorizePartner = func(ctx context.Context, hash []byte, expected requestscope.Scope, partnerID string) (context.Context, error) {
			session, err := operators.AuthenticateHash(ctx, hash)
			if err != nil {
				return nil, err
			}
			if session.OperatorID != expected.UserID || session.PartnerID != partnerID {
				return nil, apperror.New(apperror.Unauthenticated, "live_scope_changed", "La sesión cambió.")
			}
			return deliveryhttp.WithOperatorReplay(requestscope.With(ctx, expected), session), nil
		}
	}

	accessRepo := subscriptionpg.NewAccess(db)
	access := subscriptionapp.NewAccess(accessRepo)
	stock.WithModuleAccess(access)
	menu.WithModuleAccess(access)
	subscriptions := subscriptionapp.New(subscriptionpg.New(db), work, audit)
	organizations := orgapp.New(orgpg.New(db), work, access, audit)
	profiles := orgapp.NewRestaurantProfiles(orgpg.NewRestaurantProfiles(db), menu.RestaurantMedia())
	platform := platformapp.New(platformpg.New(db), work, organizations, subscriptions,
		credentials.Credentials{}, platformdiag.Diagnostics{}, platformdiag.Diagnostics{})
	platform.WithWhatsAppLinks(platformpg.New(db))
	platform.WithWhatsApp(platformwhatsapp.New(os.Getenv("FUDIA_CONCIERGE_URL"), os.Getenv("FUDIA_CONCIERGE_API_KEY")))

	paymentsRepo := billingpg.NewPayments(db)
	methods := billingapp.NewMethods(billingpg.NewMethods(db), work)
	attendanceRepo := attendancepg.New(db)
	personnel := billingapp.NewPersonnel(billingpg.NewPersonnel(paymentsRepo), attendanceRepo, paymentsRepo, billingpg.NewExpenses(db), methods, work, identityService, notices).WithAccess(access)
	attendance := attendanceapp.New(attendanceRepo, work, identityService, access).WithFinances(personnel)
	identityAdminRepo := identitypg.NewAdministration(db)
	tips := billingapp.NewTips(paymentsRepo, work)
	platform.WithTips(tips)
	organizations.WithTips(tips)
	taxRepository := orgpg.NewTaxes(db)
	taxes := orgapp.NewTaxes(taxRepository)
	fiscalDocuments, einvoicingHandler := newEInvoicing(db, work, audit, orders, taxes, access)
	payments := billingapp.NewPayments(paymentsRepo, work, audit, methods, orders).WithAuthorization(identityService).WithTips(tips).WithFiscal(fiscalDocuments).WithDeposits(paymentsRepo).WithTaxes(taxes)
	customers := customerapp.New(customerpg.New(db))
	thirdParties := thirdpartyapp.New(thirdpartypg.New(db), work, identityService, audit)
	benefits := billingapp.NewBenefits(billingpg.NewBenefits(paymentsRepo), payments, orders, work, identityService).WithExternalDirectory(thirdParties)

	// Fudia Pay: dispositivos de pago vinculados por QR y notificaciones de
	// pagos de Yape y Plin que Caja revisa y confirma.
	payRepo := paydetectpg.New(db)
	payDevices := paydetectapp.NewPayDevices(payRepo)
	payDetector := paydetectapp.NewDetector(payRepo, work).WithNotices(notices)
	payNotifications := paydetectapp.NewNotifications(payRepo).
		WithOrderLooker(orderpg.New(db)).
		WithPaymentRegisterer(payments)

	reservations := serviceapp.NewReservations(servicepg.NewReservations(db), work, audit).WithNotices(notices).WithDeposits(payments)

	concierge := conciergeapp.New(conciergepg.New(db), menu, orders, audit).WithBranding(profiles).WithCustomers(customers).WithNotices(notices)
	concierge.WithDirectory(conciergepg.New(db), platform, work)
	concierge.WithDeliveryTracking(dispatcher)
	concierge.WithReservations(serviceapp.NewOnlineReservations(reservations, servicepg.NewReservations(db), access))

	// Correo de la plataforma: switch por tipo en la base, kill-switch de
	// entorno (MAILING_ENABLED), bandeja con reintentos y alertas operativas
	// hacia el personal configurado. Sin transporte todo queda en silencio.
	mailingSettings := mailingpg.NewSettings(db)
	mailingMessages := mailingpg.NewMessages(db)
	mailingTransport := mailingsender.FromEnvironment()
	mailing := mailingapp.NewService(mailingSettings, mailingMessages, mailingTransport, mailingMaster, mailingAppLink, mailingOpsRecipients)
	mailing.WithPasswordLinks(mailingPasswordLinkKeys())
	passwordLinks := identityapp.NewPasswordLinks(identitypg.New(db), work, credentials.Credentials{}, mailing, audit)
	platform.WithInvitations(passwordLinks)
	operationalReports := reportapp.NewOperationalReports(reportpg.New(db))
	mailingAlerts := mailingapp.NewAlerts(mailing, operationalConditions{db: db, reports: operationalReports}, mailingpg.NewAlertStates(db), work)

	return httpapi.NewWithHandlers(httpapi.Handlers{
		Attendance: attendancehttp.New(attendance), Personnel: billinghttp.NewPersonnel(personnel),
		Live: live,
		Delivery: deliveryhttp.New(deliveryapp.NewPartners(deliveryRepo, work), dispatcher).
			WithOperators(operators, os.Getenv("FOODS_COOKIE_SECURE") == "true").WithLive(live),
		RestaurantProfile: orghttp.New(organizations).WithProfiles(profiles),
		Tips:              billinghttp.NewTips(tips),
		SpecialTaxes:      orghttp.NewSpecialTaxes(orgapp.NewSpecialTaxes(taxRepository, audit)),
		Organizations:     orghttp.New(organizations),
		EInvoicing:        einvoicingHandler,
		Subscriptions:     subscriptionhttp.New(subscriptions),
		Platform:          platformhttp.New(platform),
		Concierge:         conciergehttp.New(concierge, func() string { return os.Getenv("FUDIA_CONCIERGE_API_KEY") }).WithLive(live).WithReplayStore(database.NewRequestSignatures(db)),
		ConciergeUsage:    conciergehttp.NewUsage(conciergeapp.NewUsage(conciergepg.NewUsage(db), conciergepg.New(db), work, audit).WithTableGuard(concierge).WithOrigins(conciergepg.NewUsage(db), platform)),
		MenuCatalog:       menuhttp.NewCatalog(menu),
		Payments:          billinghttp.NewPayments(payments),
		Benefits:          billinghttp.NewBenefits(benefits),
		ThirdParties:      thirdpartyhttp.New(thirdParties),
		PayDetect:         paydetecthttp.New(payDevices, payDetector, payNotifications).WithWaker(paydetectapp.NewWaker(payRepo, payPush)),
		Cash:              billinghttp.NewCash(billingapp.NewCash(paymentsRepo, work).WithTips(tips)),
		PaymentMethods:    billinghttp.NewMethods(methods),
		Floor:             servicehttp.NewFloor(serviceapp.NewFloor(servicepg.NewFloor(db), work, audit)),
		Reservations:      servicehttp.NewReservations(reservations),
		Reporting: reporthttp.New(reportapp.New(reportpg.New(db), work, identityAdminRepo).WithProductPhotos(menu)).
			WithReportService(reportapp.New(nil, database.NewUnitOfWork(reportDB), nil).
				WithReports(reportpg.New(reportDB)).WithReportConcurrency(int(reportDB.Config().MaxConns))),
		Expenses:               billinghttp.NewExpenses(billingapp.NewExpenses(billingpg.NewExpenses(db), work, methods, audit)),
		Modules:                subscriptionhttp.NewModules(subscriptionapp.NewModules(accessRepo, access, audit)),
		IdentityAdministration: identityhttp.NewAdministration(identityapp.NewAdministration(identityAdminRepo, work, credentials.Credentials{}, access, audit).WithCashCollection(payments).WithMailing(mailing).WithInvitations(passwordLinks).WithStaffDirectory(attendance).WithAuthorizer(identityService)),
		Identity:               identityhttp.New(identityService, os.Getenv("FOODS_COOKIE_SECURE") == "true").WithPasswordLinks(passwordLinks).WithRateLimiter(database.NewRateLimits(db)).WithSessionRateLimiter(ratelimit.NewAggregating(database.NewRateLimits(db))).WithClientAddress(clientAddressFromEnv()),
		Mailing:                mailinghttp.New(mailing),
		Customers:              customerhttp.New(customers),
		InventoryStock:         inventoryhttp.NewStock(stock),
		Purchasing:             purchasehttp.New(purchaseapp.New(purchasepg.New(db), work, audit, inventoryapp.NewPurchaseLedger(inventoryRepo))),
		Orders:                 orderhttp.New(orders),
		Notices:                noticehttp.New(notices),
		InventoryUnits:         inventoryhttp.NewUnits(inventoryapp.NewUnits(inventorypg.NewUnits(db))),
	}), &deliveryMaintenance{dispatcher: dispatcher, operators: operators, documents: fiscalDocuments}, reservationMaintenance{reservations, payments}, mailingMaintenance{service: mailing, alerts: mailingAlerts}
}

// configurePayPush prepara el push de Fudia Pay (FCM_PROJECT_ID: proyecto de
// Firebase). Es de mejor esfuerzo: sin configuración o sin credenciales la API
// arranca igual y los teléfonos dependen de su alarma de respaldo.
func configurePayPush(ctx context.Context, logger *slog.Logger) paydetectapp.Pusher {
	project := strings.TrimSpace(os.Getenv("FCM_PROJECT_ID"))
	if project == "" {
		return nil
	}
	client, err := paydetectfcm.New(ctx, project)
	if err != nil {
		logger.Warn("pay_push_unavailable", observability.ErrorAttrs(err)...)
		return nil
	}
	return client
}

func configureProductImages(ctx context.Context, db *pgxpool.Pool) (*menuapp.ProductImages, func(), error) {
	provider := os.Getenv("PRODUCT_IMAGE_STORAGE")
	if provider == "" || provider == "local" {
		return nil, func() {}, nil
	}
	if provider != "gcs" || os.Getenv("PRODUCT_IMAGES_SIGNER") == "" {
		return nil, nil, fmt.Errorf("configure PRODUCT_IMAGE_STORAGE=gcs and PRODUCT_IMAGES_SIGNER")
	}
	store, err := menugcs.New(ctx, os.Getenv("PRODUCT_IMAGES_BUCKET"), os.Getenv("PRODUCT_IMAGES_SIGNER"))
	if err != nil {
		return nil, nil, err
	}
	return menuapp.NewProductImages(menupg.NewImages(db), store), store.Close, nil
}
