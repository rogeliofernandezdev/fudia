/** API pública liviana de Pedidos para otras verticales (Venta, Cobro): estado de preparación por línea. */
export type {ServiceItem} from "./domain/service-flow";
export {lineServiceState} from "./presentation/order-meta";
export {OrderChannel} from "./presentation/order-channel";
/** Dashboard › «Pedidos recientes»: el mismo listado, estado y canal que Pedidos. */
export type {Order} from "./domain/types";
export {listOrders} from "./infrastructure/orders-api";
export {channelIcons,orderStatus,parseIsoDate,serviceChannel} from "./presentation/order-meta";
