import type {ServiceItem} from "../../orders/domain/service-flow";
import type {ComboSelection,ModifierSelection} from "./catalog-types";

export type OrderItemSelection={groupId:string;groupName:string;productId:string;name:string;quantity?:number;surcharge:string};
export type OrderItemModifier={groupId:string;groupName:string;optionId:string;name:string;surcharge:string};
export type OrderItem={id:string;productId:string;name:string;qty:string;unitPrice:string;note:string;itemType:"product"|"combo";selections?:OrderItemSelection[];modifiers?:OrderItemModifier[]};
export type Order={
 version?:string;
 id:string;code:string;channel:string;status:string;completedAt?:string;billClosedAt?:string;accountState?:"open"|"awaiting_payment"|"paid";serviceItems?:ServiceItem[];customerId:string;customerName:string;customerPhone:string;
 address:string;reference:string;tableId:string;tableName:string;notes:string;subtotal:string;deliveryFee:string;total:string;
 waiterId?:string;waiterName?:string;collectedByNames?:string[];
 createdAt:string;updatedAt:string;itemCount?:number;items?:OrderItem[];paidAmount?:string;remainingAmount?:string;paymentStatus?:"pending"|"partial"|"paid";
};
export type FloorReservation={id:string;customerName:string;startsAt:string;endsAt:string;toleranceMinutes:number;status:"pending"|"confirmed"|"seated"};
export type FloorSnapshot={items:FloorTable[];observedAt?:string;nextChangeAt?:string};
export type FloorTable={id:string;name:string;zone:string;seats:number;occupiedSince?:string;reservation?:FloorReservation;upcomingReservation?:FloorReservation;order:Order|null};
export type LineDraft={
 lineKey:string;sourceItemId?:string;repriceCombo?:boolean;itemType:"product"|"combo";productId:string;name:string;
 qty:number;unitPrice:number;note:string;selections:ComboSelection[];
 /** Opciones elegidas de un plato simple (vacío en combos). */
 modifiers?:ModifierSelection[];
 /** Imagen de presentación del catálogo; no forma parte del payload del pedido. */
 imageUrl?:string|null;
 /** Destino de atención del producto para priorizar atajos de nota en la comanda. */
 serviceDestination?:"kitchen"|"bar"|"direct";
};
export type Draft={
 expectedVersion?:string;
 channel:string;customerName:string;customerPhone:string;address:string;reference:string;tableId:string;notes:string;
 deliveryFee:string;lines:LineDraft[];
};
