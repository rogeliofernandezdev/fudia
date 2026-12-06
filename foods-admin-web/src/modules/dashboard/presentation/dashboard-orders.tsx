"use client";
import Link from "next/link";
import type {CSSProperties} from "react";
import {useQuery} from "@tanstack/react-query";
import {DataTable} from "@/design-system/data-table";
import {Icon} from "@/design-system/icons";
import {Status} from "@/design-system/page-header";
import {channelIcons,listOrders,orderStatus,parseIsoDate,serviceChannel,type Order} from "@/modules/operations/orders";
import {useMoney} from "@/providers";
import {pageRoutes} from "@/shared/routing/page-routes";

const ATTENTION_ORDERS=6;

/** «04» → «Mesa 04», como en «Ahora mismo»; un nombre que ya dice «Mesa» se respeta. */
const tableTitle=(name:string)=>/^mesa\b/i.test(name.trim())?name.trim():`Mesa ${name.trim()}`;

/** «hace 4 min», «hace 2 h»; desde un día, «hace 3 d». */
export function elapsed(iso:string,now=Date.now()){
  const date=parseIsoDate(iso);
  if(!date)return "";
  const minutes=Math.max(0,Math.floor((now-date.getTime())/60000));
  if(minutes<1)return "Recién";
  if(minutes<60)return `hace ${minutes} min`;
  const hours=Math.floor(minutes/60);
  return hours<24?`hace ${hours} h`:`hace ${Math.floor(hours/24)} d`;
}

/**
 * Hasta seis pendientes, priorizados por el backend antes de paginar, sin
 * limitarse al periodo comercial del Dashboard. Cada fila abre el
 * detalle en Pedidos; el código `PED-…` es el único código visible permitido.
 */
export function AttentionOrders({className="",style}:{className?:string;style?:CSSProperties}){
  const money=useMoney();
  const list=useQuery({queryKey:["orders","dashboard-attention"],queryFn:context=>listOrders({q:"",channel:"",status:"",page:1,pageSize:ATTENTION_ORDERS,attention:true},context?.signal),meta:{live:["orders","kitchen","payments","delivery","catalog"],poll:10_000,liveThrottle:5_000}});
  const channelLabel=(value:string)=>list.data?.channelOptions.find(option=>option.value===value)?.label??value;
  const items:Order[]=list.data?.items.slice(0,ATTENTION_ORDERS)??[];
  return <section className={`panel dash-card dash-orders ${className}`.trim()} style={style} aria-label="Pedidos por atender">
    <header><h2>Pedidos por atender</h2><Link href={`${pageRoutes.orders}?attention=true`} prefetch={false} className="button secondary dash-card-action">Ver todos{list.data&&!list.isError?` (${list.data.total})`:""}</Link></header>
    {list.isLoading?<ul className="dashboard-skeleton dashboard-skeleton-rows" aria-label="Cargando pedidos" aria-busy="true">{Array.from({length:4},(_,row)=><li key={row}><i className="sk" style={{width:"var(--size-36)",height:"var(--size-36)",borderRadius:"50%"}}/><i className="sk" style={{width:"var(--size-150)",height:"var(--size-11)"}}/><i className="sk" style={{width:"var(--size-70)",height:"var(--size-11)",marginLeft:"auto"}}/></li>)}</ul>
    :list.isError?<div className="dashboard-empty compact error"><Icon name="alert" size={20}/><b>No pudimos leer los pedidos</b><p>{list.error.message}</p><button type="button" className="button secondary" onClick={()=>void list.refetch()}>Reintentar</button></div>
    :!items.length?<div className="dashboard-empty compact"><Icon name="shoppingBagCheck" size={20}/><b>Todo al día</b><p>No hay pedidos por atender.</p></div>
    :<DataTable label="Pedidos por atender" className="dash-orders-table">
      <thead><tr><th scope="col">Pedido</th><th scope="col">Mesa o cliente</th><th scope="col">Estado</th><th scope="col">Total</th><th scope="col" aria-label="Acciones"/></tr></thead>
      <tbody>{items.map(order=>{
        const meta=orderStatus(order.operationalStatus??order.status);
        const service=serviceChannel(order.channel);
        const subject=order.tableName?tableTitle(order.tableName):order.customerName||channelLabel(service);
        return <tr key={order.id}>
          <td><b className="dash-order-code">{order.code}</b>{order.attention&&<small className="dash-order-attention">{order.attention.label}</small>}<small><time dateTime={order.attention?.since??order.createdAt}>{elapsed(order.attention?.since??order.createdAt)}</time></small></td>
          <td><span className="dash-order-subject"><span className={`dash-order-channel ${service}`} aria-hidden="true"><Icon name={channelIcons[service]??"receipt"} size={16}/></span><span><b>{subject}</b><small>{channelLabel(service)}</small></span></span></td>
          <td><Status tone={meta.tone}>{meta.label}</Status></td>
          <td><b className="dash-order-total">{money(order.total)}</b></td>
          <td><Link href={`${pageRoutes.orders}?attention=true&orderId=${order.id}`} prefetch={false} className="button secondary dash-order-view" aria-label={`Ver pedido ${order.code}`}>Ver</Link></td>
        </tr>;
      })}</tbody>
    </DataTable>}
  </section>;
}
