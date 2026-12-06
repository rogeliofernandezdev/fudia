import {OrdersManager} from "@/modules/operations";

/** `?orderId=` abre el detalle del pedido (por ejemplo, desde un aviso); `?new=1`, el alta manual (Dashboard). */
export default async function Page({searchParams}:{searchParams:Promise<{orderId?:string;new?:string}>}){
 const params=await searchParams;
 return <OrdersManager initialOrderId={params.orderId} initialCreate={params.new==="1"}/>;
}
