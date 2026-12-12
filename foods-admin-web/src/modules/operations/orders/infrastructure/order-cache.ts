import type {QueryClient,QueryKey} from "@tanstack/react-query";
import {cacheConfirmedQuery} from "@/shared/live/confirmed-queries";
import {preferEntityVersion} from "@/shared/live/live-responses";
import type {Order,OrdersResponse} from "../domain/types";
import {ordersPath} from "./orders-api";

/** Use the confirmed write response immediately, including on memory refetches.
 * Cancel an older read before storing it so that read cannot restore old items. */
export function cacheConfirmedOrder(client:QueryClient,order:Order){
 cacheConfirmedQuery(client,["order",order.id],`/api/admin/orders/${order.id}`,order);
 const confirmed:QueryKey[]=[["order",order.id]];
 const current=client.getQueryData<Order>(["order",order.id])!;
 for(const query of client.getQueryCache().findAll({queryKey:["orders"]})){
  const [,q,channel,status,page,pageSize,attention]=query.queryKey;
  const data=query.state.data as OrdersResponse|undefined;
  if(query.state.status!=="success"||!data?.items||attention||typeof q!=="string"||typeof channel!=="string"||typeof status!=="string"||typeof page!=="number"||typeof pageSize!=="number")continue;
  const previous=data.items.find(item=>item.id===current.id);
  if(!previous)continue;
  const selected=preferEntityVersion(current,previous);
  // The page's membership, ordering and counts are still authoritative only
  // when none of their inputs changed. Attention has independent priorities.
  const stable=!selected.completedAt&&selected.paymentStatus!=="paid"&&["code","status","channel","customerName","customerPhone","tableId","tableName","createdAt","completedAt"].every(field=>previous[field as keyof Order]===selected[field as keyof Order]);
  if(!stable)continue;
  const next={...data,items:data.items.map(item=>item.id===selected.id?{...item,...selected}:item)};
  cacheConfirmedQuery(client,query.queryKey,`/api/admin/${ordersPath({q,channel,status,page,pageSize})}`,next);
  confirmed.push(query.queryKey);
 }
 return confirmed;
}
