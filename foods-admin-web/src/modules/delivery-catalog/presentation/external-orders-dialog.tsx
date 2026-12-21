"use client";

import {useState} from "react";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {
  Button,DataTable,EmptyState,ErrorState,FormField,InlineNotice,Input,Modal,ModalBody,ModalCancel,ModalFooter,TableSkeleton,
} from "@/design-system";
import {refreshQueriesAfterWrite} from "@/shared/live/confirmed-queries";
import {decideExternalOrder,externalOrdersKey,listExternalOrders,type ExternalReceipt} from "../infrastructure/orders-api";

function money(amount: number,currency:string) {
  return new Intl.NumberFormat("es-PE",{style:"currency",currency,minimumFractionDigits:2,maximumFractionDigits:2}).format(amount/100);
}

export function ExternalOrdersDialog({locationId,close,onAccepted}: {
  locationId:string; close:()=>void; onAccepted:(id:string)=>void;
}) {
  const client=useQueryClient();
  const [selected,setSelected]=useState<string|null>(null);
  const [rejecting,setRejecting]=useState(false);
  const [reason,setReason]=useState("");
  const query=useQuery({
    queryKey:[...externalOrdersKey,locationId],queryFn:({signal})=>listExternalOrders(signal),
    meta:{live:["orders"]},
  });
  const current=query.data?.items.find(({id})=>id===selected);
  const save=useMutation({
    mutationFn:({id,decision}:{id:string;decision:"accept"|"reject"})=>decideExternalOrder(id,decision,reason.trim()),
    onSuccess:(result)=>{
      void refreshQueriesAfterWrite(client,[externalOrdersKey,["orders"],["pos-orders"],["kitchen-tickets"]]);
      setSelected(null);setRejecting(false);setReason("");
      if(result.orderId) onAccepted(result.orderId);
    },
  });
  const amounts=current?.order.amounts;
  const breakdown=amounts ? [
    ["Total del pedido",amounts.totalMinor],
    ["Por cobrar en caja Fudia",amounts.restaurantCollectMinor],
    ["Delivery",amounts.deliveryMinor],
    ["Comisión",amounts.commissionMinor],
    ["Impuesto de comisión",amounts.commissionTaxMinor],
    ["Neto informado del restaurante",amounts.restaurantReceivableMinor],
  ] as const : [];
  const columns=["Pedido","Proveedor","Total","Acciones"];
  return <Modal title="Pedidos externos" size="lg" onClose={close} busy={save.isPending}>
    <ModalBody>
      {current && amounts ? <>
        <p><strong>{current.order.customerName || "Cliente"}</strong> · {current.businessName}</p>
        {current.order.notes && <p>{current.order.notes}</p>}
        <DataTable label="Platos del pedido"><thead><tr><th>Plato</th><th>Cantidad</th><th>Precio unitario</th></tr></thead>
          <tbody>{current.order.lines.map((line,index)=><tr key={index}>
            <td>{current.productNames?.[index] || "Plato"}{line.note && <small>{line.note}</small>}</td>
            <td>{line.quantity}</td><td>{money(line.unitMinor,amounts.currency)}</td>
          </tr>)}</tbody>
        </DataTable>
        <dl>{breakdown.map(([label,value])=>value!==undefined&&<div key={label}>
          <dt>{label}</dt><dd>{money(value,amounts.currency)}</dd>
        </div>)}</dl>
        {rejecting && <FormField label="Motivo del rechazo">
          <Input value={reason} maxLength={300} onChange={(event)=>setReason(event.target.value)} />
        </FormField>}
      </> : query.isPending ? <TableSkeleton columns={columns} label="Cargando pedidos externos"/>
        : query.isError ? <ErrorState title="No pudimos cargar los pedidos externos" text={query.error.message}
          onRetry={()=>void query.refetch()} retrying={query.isFetching}/>
        : query.data.items.length===0 ? <EmptyState icon="receipt" title="No hay pedidos externos pendientes" />
        : <DataTable label="Pedidos externos pendientes"><thead><tr>{columns.map((label)=><th key={label}>{label}</th>)}</tr></thead>
          <tbody>{query.data.items.map((row)=><tr key={row.id}>
            <td>{row.order.customerName||"Cliente"}<small>{new Date(row.receivedAt).toLocaleTimeString("es-PE",{hour:"2-digit",minute:"2-digit"})}</small></td>
            <td>{row.businessName}</td><td>{money(row.order.amounts.totalMinor,row.order.amounts.currency)}</td>
            <td><Button kind="secondary" onClick={()=>{save.reset();setSelected(row.id)}}>Revisar</Button></td>
          </tr>)}</tbody></DataTable>}
      {save.error && <InlineNotice tone="danger">{save.error.message}</InlineNotice>}
    </ModalBody>
    <ModalFooter>
      {current ? <>
        <Button action="back" disabled={save.isPending} onClick={()=>{
          save.reset();
          if(rejecting){setRejecting(false);setReason("")}else setSelected(null);
        }}>Anterior</Button>
        {rejecting ? <Button action="cancel-record" disabled={!reason.trim()||save.isPending}
          onClick={()=>save.mutate({id:current.id,decision:"reject"})}>Confirmar rechazo</Button>
          : <><Button action="cancel-record" disabled={save.isPending} onClick={()=>{save.reset();setRejecting(true)}}>Rechazar</Button>
            <Button disabled={save.isPending} onClick={()=>save.mutate({id:current.id,decision:"accept"})}>Aceptar y enviar a cocina</Button></>}
      </> : <ModalCancel label="Cerrar"/>}
    </ModalFooter>
  </Modal>;
}
