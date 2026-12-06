/** API pública liviana de Pedidos para otras verticales (Venta, Cobro): estado de preparación por línea. */
export type {ServiceItem} from "./domain/service-flow";
export {lineServiceState} from "./presentation/order-meta";
export {OrderChannel} from "./presentation/order-channel";
/** Dashboard › «Pedidos por atender»: prioridad del API, estado y canal compartidos. */
export type {Order} from "./domain/types";
export {listOrders} from "./infrastructure/orders-api";
export {channelIcons,orderStatus,parseIsoDate,serviceChannel} from "./presentation/order-meta";
