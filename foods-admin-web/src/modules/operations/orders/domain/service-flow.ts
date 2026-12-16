export type ServiceItem={id:string;orderItemId:string;productId:string;name:string;qty:string;destination:"kitchen"|"bar"|"direct";destinationLabel:string;status:string;statusLabel:string};
export type TableAccount={id:string;channel:string;tableId?:string;tableName?:string;/** "counter" en la venta por mostrador. */origin?:string;status:string;completedAt?:string;billClosedAt?:string;accountState?:"open"|"awaiting_payment"|"paid";waiterId?:string;paidAmount?:string;remainingAmount?:string;total:string;serviceItems?:ServiceItem[]};

/**
 * El administrador de plataforma no cobra (2026-11-14): no pertenece a la empresa
 * y el cobro queda a nombre de un usuario de ella. El backend responde
 * `platform_admin_cannot_collect`.
 */
export function canCollectOrder(order:{channel:string;tableId?:string|null;tableName?:string|null;waiterId?:string},user:{id:string;platformAdmin?:boolean}|null|undefined,canManageCash:boolean,assigned:boolean){
 if(user?.platformAdmin)return false;
 return canManageCash||Boolean(assigned&&user&&tableAccount(order)&&order.waiterId===user.id);
}

/**
 * Cuenta de mesa: Salón y los pedidos QR (WhatsApp o chat web) asociados a una
 * mesa. Se entrega primero, el cliente pide la cuenta, el mozo la cierra y Caja
 * cobra al final (2026-12-02). Recojo, delivery y mostrador cobran antes de entregar.
 */
export function tableAccount(order:{channel:string;tableId?:string|null;tableName?:string|null}){
 return order.channel==="salon"||(order.channel==="whatsapp"&&Boolean(order.tableId||order.tableName));
}

export function canAddConsumption(order:TableAccount){
 return order.channel==="salon"&&!order.completedAt&&!order.billClosedAt&&order.status!=="cancelado"&&order.status!=="nuevo"&&order.accountState!=="paid"&&!(Number(order.paidAmount)>0&&Number(order.remainingAmount)<=0);
}
function allProductsDelivered(order:Pick<TableAccount,"status"|"serviceItems">){
 return order.status==="entregado"&&(!order.serviceItems?.length||order.serviceItems.every(item=>item.status==="entregado"));
}
export function canCloseAccount(order:TableAccount){
 return tableAccount(order)&&!order.completedAt&&!order.billClosedAt&&allProductsDelivered(order);
}
/**
 * Cambio de mesa: permitido mientras la cuenta en mesa siga abierta antes de
 * cerrar la cuenta (`billClosedAt`). Al cerrar la cuenta solo resta cobrar.
 */
export function canTransferOrderTable(order:Pick<TableAccount,"channel"|"tableId"|"tableName"|"status"|"completedAt"|"billClosedAt">){
 return tableAccount(order)&&Boolean(order.tableId)&&!order.completedAt&&!order.billClosedAt&&order.status!=="cancelado";
}
export function canChargeAccount(order:Pick<TableAccount,"channel"|"status"|"billClosedAt"|"completedAt"|"serviceItems"|"tableId"|"tableName">&{origin?:string}){
 // Venta por mostrador: preparación y pago son independientes; se cobra mientras no esté cancelada ni finalizada.
 if(order.origin==="counter")return !order.completedAt&&order.status!=="cancelado";
 return !order.completedAt&&order.status!=="cancelado"&&order.status!=="nuevo"&&(tableAccount(order)?Boolean(order.billClosedAt)&&allProductsDelivered(order):["listo","en_camino","entregado"].includes(order.status));
}
