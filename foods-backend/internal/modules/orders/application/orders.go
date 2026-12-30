package application

import (
	"context"
	"errors"
	audit "github.com/foods-platform/foods-backend/internal/modules/audit/application"
	deliverycontracts "github.com/foods-platform/foods-backend/internal/modules/delivery/contracts"
	noticecontracts "github.com/foods-platform/foods-backend/internal/modules/notifications/contracts"
	"github.com/foods-platform/foods-backend/internal/modules/orders/domain"
	servicecontracts "github.com/foods-platform/foods-backend/internal/modules/service/contracts"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
)

type scope = requestscope.Scope

var ErrNotFound = errors.New("order record not found")

type Orders struct {
	stock   OrderStock
	repo    OrderRepository
	work    unitofwork.Manager
	audit   audit.Repository
	notices noticecontracts.Publisher
	// dispatch ofrece los pedidos de delivery a las centrales de Delivery Fudia.
	dispatch     deliverycontracts.OrderDispatch
	reservations servicecontracts.TableReservations
}

func (a *Orders) WithReservations(reservations servicecontracts.TableReservations) *Orders {
	a.reservations = reservations
	return a
}

func New(repo OrderRepository, work unitofwork.Manager, audit audit.Repository, stock OrderStock) *Orders {
	return &Orders{repo: repo, work: work, audit: audit, stock: stock}
}

// WithNotices avisa al personal cuando una comanda queda lista para entregar.
func (a *Orders) WithNotices(notices noticecontracts.Publisher) *Orders {
	a.notices = notices
	return a
}

// WithDispatch conecta el despacho a las centrales de Delivery Fudia.
func (a *Orders) WithDispatch(dispatch deliverycontracts.OrderDispatch) *Orders {
	a.dispatch = dispatch
	return a
}

// dispatchChanged avisa al despacho, después del commit y con mejor esfuerzo,
// que el pedido cambió (confirmado, cancelado o listo para recoger).
func (a *Orders) dispatchChanged(ctx context.Context, s scope, orderID string) {
	if a.dispatch != nil {
		a.dispatch.OrderChanged(ctx, s, orderID)
	}
}

// noticeOnTheWay avisa al cliente de WhatsApp que su delivery salió del local.
func (a *Orders) noticeOnTheWay(ctx context.Context, s scope, o domain.Order) error {
	if a.notices == nil || o.Channel != "delivery" {
		return nil
	}
	conversationID, err := a.repo.ConciergeConversation(ctx, s, o.ID)
	if errors.Is(err, ErrNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	if customer, ok := noticecontracts.OrderOnTheWayForCustomer(o.ID, o.Channel, o.CustomerPhone, conversationID); ok {
		return a.notices.PublishCustomer(ctx, s, customer)
	}
	return nil
}

// noticeCompleted avisa a cada conversación de Concierge del pedido que su pago
// se registró con éxito y la atención terminó.
func (a *Orders) noticeCompleted(ctx context.Context, s scope, orderID string) error {
	if a.notices == nil {
		return nil
	}
	recipients, err := a.repo.ConciergeOrderRecipients(ctx, s, orderID)
	if err != nil {
		return err
	}
	for _, recipient := range recipients {
		if customer, ok := noticecontracts.OrderCompletedForCustomer(orderID, recipient.Phone, recipient.ConversationID); ok {
			if err = a.notices.PublishCustomer(ctx, s, customer); err != nil {
				return err
			}
		}
	}
	return nil
}

// noticeCancelled avisa a cada conversación de Concierge del pedido que fue
// cancelado por el personal del local para limpiar su sesión y seguimiento.
func (a *Orders) noticeCancelled(ctx context.Context, s scope, orderID string) error {
	if a.notices == nil {
		return nil
	}
	recipients, err := a.repo.ConciergeOrderRecipients(ctx, s, orderID)
	if err != nil {
		return err
	}
	for _, recipient := range recipients {
		if customer, ok := noticecontracts.OrderCancelledForCustomer(orderID, recipient.Phone, recipient.ConversationID); ok {
			if err = a.notices.PublishCustomer(ctx, s, customer); err != nil {
				return err
			}
		}
	}
	return nil
}

// noticeReady persists staff and customer notices in the caller's transaction.
// Customer delivery uses the existing durable customer_notices outbox.
func (a *Orders) noticeReady(ctx context.Context, s scope, orderID, ticketID, station string) error {
	if a.notices == nil {
		return nil
	}
	o, err := a.repo.Record(ctx, s, orderID)
	if err != nil {
		return err
	}
	if err = a.notices.Publish(ctx, s, noticecontracts.OrderReady(ticketID, station, o.ID, o.TableID, o.TableName, o.Code, o.CustomerName)); err != nil {
		return err
	}
	if o.Status != "listo" {
		return nil
	}
	conversationID, err := a.repo.ConciergeConversation(ctx, s, o.ID)
	if errors.Is(err, ErrNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	if customer, ok := noticecontracts.OrderReadyForCustomer(o.ID, o.Channel, o.CustomerPhone, conversationID); ok {
		return a.notices.PublishCustomer(ctx, s, customer)
	}
	return nil
}

func orderFailure(kind apperror.Kind, code, message string) error {
	return apperror.New(kind, code, message)
}

type OrderRepository interface {
	LockAppendState(context.Context, scope, string, AppendInput) (AppendState, error)
	InsertAppendItems(context.Context, scope, string, string, []domain.PreparedOrderItem) error
	AppendDetail(context.Context, scope, string, float64) (domain.Order, float64, error)
	CreateQROrder(ctx context.Context, s scope, tableID string, in QROrderInput, subtotal float64, customerID string) (domain.Order, error)
	// RegisterConciergeCustomer prerregistra al comensal de WhatsApp por su número en la empresa del pedido.
	RegisterConciergeCustomer(ctx context.Context, s scope, phone string, name string) (string, error)
	LockQRTable(ctx context.Context, s scope, tableID string, token string) (string, error)
	// ShareCounterQR valida el QR de mostrador sin bloquear pedidos simultáneos (FOR SHARE).
	ShareCounterQR(ctx context.Context, s scope, tableID string, token string) error
	QRRequestOrder(ctx context.Context, s scope, tableID string, in QROrderInput) (string, error)
	LockQRTableOrder(ctx context.Context, s scope, tableID string) (string, string, string, float64, float64, *string, bool, bool, error)
	StaleTableAccount(ctx context.Context, s scope, tableID string, idleSeconds int) (orderID, lastActivity string, stale bool, err error)
	QROrderTotal(ctx context.Context, s scope, openOrderID string) (float64, error)
	UpdateQRSubtotal(ctx context.Context, s scope, openOrderID string, nextSubtotal float64, nextTotal float64) (int64, error)
	SaveQRAppendRequest(ctx context.Context, s scope, tableID string, in QROrderInput, openOrderID, roundID string) (int64, error)
	// Comandas del bot: guardadas sin enviar hasta que el personal pulse «Enviar comanda».
	HoldRoundItems(ctx context.Context, s scope, orderID, roundID string) (int64, error)
	HasUnsentItems(ctx context.Context, s scope, orderID string) (bool, error)
	UnsentRecipients(ctx context.Context, s scope, orderID string) ([]domain.SendRecipient, error)
	StartKitchenSend(ctx context.Context, s scope, orderID string) error
	SendUnsentItems(ctx context.Context, s scope, orderID string) (int64, error)
	AssignAttendant(ctx context.Context, s scope, orderID, userID string) error
	AuditQRAppend(ctx context.Context, s scope, tableID string, in QROrderInput, openOrderID string, openChannel string) (int64, error)
	SaveQRCreateRequest(ctx context.Context, s scope, tableID string, in QROrderInput, out domain.Order, roundID string) (int64, error)
	AuditQRCreated(ctx context.Context, s scope, tableID string, in QROrderInput, out domain.Order) (int64, error)
	OpenTableOrder(context.Context, scope, string) (domain.Order, error)
	LockConciergeDeliveryRequest(ctx context.Context, s scope, requestID string) error
	ConciergeDeliveryRequestOrder(ctx context.Context, s scope, requestID string) (string, error)
	CreateConciergeDeliveryOrder(ctx context.Context, s scope, in ConciergeDeliveryInput, subtotal float64, total float64, customerID string) (domain.Order, error)
	SaveConciergeDeliveryRequest(ctx context.Context, s scope, in ConciergeDeliveryInput, orderID string) error
	AuditConciergeDeliveryCreated(ctx context.Context, s scope, in ConciergeDeliveryInput, orderID string) error
	ConciergeOrderActive(ctx context.Context, s scope, conversationID string, orderID string) (bool, error)
	// ConciergeConversation devuelve la conversación de WhatsApp que creó un pedido sin mesa.
	ConciergeConversation(ctx context.Context, s scope, orderID string) (string, error)
	// ConciergeOrderRecipients devuelve las conversaciones de Concierge asociadas al pedido.
	ConciergeOrderRecipients(ctx context.Context, s scope, orderID string) ([]domain.SendRecipient, error)
	LockPaidCompletion(ctx context.Context, s scope, id string) (float64, string, bool, error)
	CompletionPaid(ctx context.Context, s scope, id string) (float64, error)
	CompletionPending(ctx context.Context, s scope, id string) (bool, error)
	DeliverPaidItems(ctx context.Context, s scope, id string) (int64, error)
	CompletePaidOrder(ctx context.Context, s scope, id string) (int64, error)
	// KitchenQueues lee en una ida y vuelta las comandas sin rondas, las rondas y
	// la preparación por área de Cocina.
	KitchenQueues(context.Context, scope, string, string) (domain.KitchenQueues, error)
	TargetMinutes(context.Context, scope, string, string) (*int, error)
	// TicketContents devuelve, en el mismo orden, líneas y tiempo objetivo de cada comanda.
	TicketContents(ctx context.Context, s scope, refs []domain.TicketRef) ([]domain.TicketContent, error)
	LockStationOrder(ctx context.Context, s scope, id string, destination string) (string, error)
	StationStatus(ctx context.Context, s scope, orderID string, id string, destination string) (string, error)
	StationPlateCounts(ctx context.Context, s scope, orderID string, id string, destination string) (int, int, error)
	UpdateStationItems(ctx context.Context, s scope, orderID string, id string, destination string, status string) (int64, error)
	UpdateStationItem(ctx context.Context, s scope, orderID string, id string, destination string, itemID string, status string) (int64, error)
	UpdateStationRound(ctx context.Context, s scope, id string) (int64, error)
	LockHistoricalRound(ctx context.Context, s scope, id string) (string, string, error)
	UpdateHistoricalRound(ctx context.Context, s scope, id string, in OrderStatusInput) (int64, error)
	LockHistoricalOrder(ctx context.Context, s scope, id string) (string, error)
	UpdateHistoricalOrder(ctx context.Context, s scope, id string, in OrderStatusInput) (int64, error)
	KitchenRoundCounts(ctx context.Context, s scope, orderID string) (int, int, int, error)
	SyncHistoricalKitchenStatus(ctx context.Context, s scope, orderID string, next string) (int64, error)
	LockServiceOrder(context.Context, scope, string) (domain.Order, error)
	OrderTableID(ctx context.Context, s scope, id string) (string, error)
	LockTransferTables(ctx context.Context, s scope, fromTableID, toTableID string) (fromName, toName, toServiceType string, err error)
	TableOccupiedByOther(ctx context.Context, s scope, tableID, excludeOrderID string) (bool, error)
	TransferOrderTable(ctx context.Context, s scope, orderID, fromTableID, toTableID, fromName, toName string) error
	CreateKitchenRound(context.Context, scope, string, string, string) (string, int, error)
	CreateAppendRound(context.Context, scope, string, AppendInput) (string, error)
	AssignOrphanItems(context.Context, scope, string, string) (int64, error)
	UndeliveredItems(context.Context, scope, string) (bool, error)
	CloseBill(ctx context.Context, s scope, o domain.Order) (int64, error)
	DeliverItem(ctx context.Context, s scope, o domain.Order, itemID string) (int64, error)
	LockCancelItemState(ctx context.Context, s scope, orderID, itemID string) (CancelItemState, error)
	RecipeProductUsage(ctx context.Context, s scope, orderID string) (map[string]float64, error)
	DeleteOrderItemAndSync(ctx context.Context, s scope, orderID, itemID, itemName string, itemQty float64, reason string) error
	AppendAlreadyExists(ctx context.Context, s scope, o domain.Order, in AppendInput) (bool, error)
	AccountPaid(ctx context.Context, s scope, o domain.Order) (bool, error)
	IdentifyRound(ctx context.Context, s scope, roundID string, in AppendInput) (int64, error)
	ReopenForAppend(ctx context.Context, s scope, o domain.Order) (int64, error)
	AddOrderTotal(ctx context.Context, s scope, o domain.Order, added float64) (int64, error)
	List(context.Context, scope, Filter) (Page, error)
	Floor(context.Context, scope) (domain.FloorSnapshot, error)
	CreateOrder(ctx context.Context, s scope, in domain.OrderInput, customerID *string, tableID *string, subtotal float64, total float64, initialStatus string) (domain.Order, error)
	CustomerActive(ctx context.Context, s scope, in domain.OrderInput) (bool, error)
	LocationPoint(ctx context.Context, s scope) (latitude *float64, longitude *float64, err error)
	LockTable(ctx context.Context, s scope, in domain.OrderInput) (string, error)
	TableOccupied(ctx context.Context, s scope, in domain.OrderInput) (bool, error)
	LockEditableOrder(ctx context.Context, s scope, id string) (string, string, string, error)
	HasServiceItems(ctx context.Context, s scope, id string) (bool, error)
	HasKitchenRounds(ctx context.Context, s scope, id string) (bool, error)
	UpdateOrder(ctx context.Context, s scope, id string, in domain.OrderUpdateInput, subtotal float64, total float64) (int64, error)
	DeleteItems(ctx context.Context, s scope, id string) (int64, error)
	LockOrderStatus(ctx context.Context, s scope, id string) (string, string, string, float64, bool, string, error)
	ServiceStarted(ctx context.Context, s scope, id string) (bool, bool, error)
	// PartnerDeliveryAssigned indica si una central de Delivery Fudia tiene el reparto
	// (aceptado, recogido o entregado). El delivery propio responde false.
	PartnerDeliveryAssigned(ctx context.Context, s scope, id string) (bool, error)
	// PartnerDeliveryActive indica si Delivery Fudia lleva el reparto (buscando,
	// sin central o ya asignado): recojo y entrega los marca el repartidor.
	PartnerDeliveryActive(ctx context.Context, s scope, id string) (bool, error)
	SubmitServiceItems(ctx context.Context, s scope, id string) (int64, error)
	PendingServiceItems(ctx context.Context, s scope, id string) (bool, error)
	DeliverServiceItems(ctx context.Context, s scope, id string) (int64, error)
	SetStatus(ctx context.Context, s scope, id string, in OrderStatusInput) (int64, error)
	Items(ctx context.Context, s scope, orderID, roundID string) ([]domain.OrderItem, error)
	ServiceItems(ctx context.Context, s scope, orderID string) ([]domain.OrderServiceItem, error)
	NetPaid(ctx context.Context, s scope, orderID string) (float64, error)
	// Detail devuelve el pedido con entregas y líneas, y lo cobrado neto, en una ida y vuelta.
	Detail(ctx context.Context, s scope, id string) (domain.Order, float64, error)
	QuantityUsage(ctx context.Context, s scope, orderID string) (map[string]float64, error)
	InsertItems(ctx context.Context, s scope, orderID, roundID string, items []domain.PreparedOrderItem) error
	SyncServiceStatus(ctx context.Context, s scope, id string) error
	CompleteDeliveredAccount(ctx context.Context, s scope, orderID string) (bool, error)
	// ReleaseDeliveryFee y RestoreDeliveryFee mueven el envío entre el pedido y
	// la central de Delivery Fudia; devuelven 0 si no había nada que cambiar.
	ReleaseDeliveryFee(ctx context.Context, s scope, orderID string) (int64, error)
	RestoreDeliveryFee(ctx context.Context, s scope, orderID string, fee float64) (int64, error)
	Record(context.Context, scope, string) (domain.Order, error)
	ExistingSelections(context.Context, scope, string) ([]domain.PreparedOrderSelection, error)
	ComboGroups(context.Context, scope, string) (map[string]*domain.ComboGroup, []string, error)
	ModifierGroups(context.Context, scope, string) (map[string]*domain.ModifierGroup, []string, error)
	// OrderProducts precarga en una consulta los productos activos del local; los
	// que no devuelve se validan uno por uno con ProductIsCombo/ProductForOrder.
	OrderProducts(ctx context.Context, s scope, productIDs []string) (map[string]domain.OrderProductSnapshot, error)
	ProductIsCombo(ctx context.Context, s scope, productID *string) (bool, error)
	ProductForOrder(ctx context.Context, s scope, productID *string) (string, float64, bool, error)
	ExistingComboItem(ctx context.Context, s scope, in domain.OrderItemInput, existingOrderID string) (string, float64, string, string, error)
	ComboForOrder(ctx context.Context, s scope, productID *string) (string, float64, bool, error)
	// LockOptionQuotas bloquea en una consulta, en orden de id, las opciones de
	// menú del pedido; las que ya no existen no aparecen en el resultado.
	LockOptionQuotas(ctx context.Context, s scope, keys []domain.ComboOptionUsageKey) (map[domain.ComboOptionUsageKey]domain.ComboOptionQuota, error)
	// OptionUsages lee en una consulta lo pedido hoy de cada opción, dentro y
	// fuera del pedido existingOrderID (vacío al crear).
	OptionUsages(ctx context.Context, s scope, existingOrderID string, keys []domain.ComboOptionUsageKey) (map[domain.ComboOptionUsageKey]domain.ComboOptionUsage, error)
}
