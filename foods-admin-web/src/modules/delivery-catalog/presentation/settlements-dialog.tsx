"use client";

import {useState} from "react";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {
  Button,DataTable,EmptyState,ErrorState,FormField,InlineNotice,Input,Modal,ModalBody,ModalCancel,ModalFooter,
  Pagination,Status,TableSkeleton,
} from "@/design-system";
import {useSession} from "@/providers";
import {formatRegionalDateTime,formatRegionalNumber} from "@/shared/i18n/regional-format";
import {refreshQueriesAfterWrite} from "@/shared/live/confirmed-queries";
import {confirmSettlement,getSettlements,settlementsKey,type SettlementEntry,type SettlementInput} from "../infrastructure/settlements-api";

function asMinor(value:string) {
  const normalized=value.trim().replace(",",".");
  if(!/^-?\d{1,10}(?:\.\d{1,2})?$/.test(normalized)) return null;
  const negative=normalized.startsWith("-");
  const [whole,fraction=""]=normalized.replace(/^-/,"").split(".");
  return (Number(whole)*100+Number((fraction+"00").slice(0,2)))*(negative?-1:1);
}

export function SettlementsDialog({connectionId,companyName,canConfirm,close}:{
  connectionId:string;companyName:string;canConfirm:boolean;close:()=>void;
}) {
  const client=useQueryClient();
  const {location}=useSession();
  const display=(value:number|null|undefined,code:string)=>value==null?"Por confirmar"
    :formatRegionalNumber(value/100,location?.country,{style:"currency",currency:code,minimumFractionDigits:2,maximumFractionDigits:2});
  // El día es el del local, no el de la computadora que lo consulta.
  const day=(value:string)=>formatRegionalDateTime(value,{country:location?.country,timeZone:location?.timezone},{day:"numeric",month:"numeric",year:"numeric"});
  const [page,setPage]=useState(1);
  const [size,setSize]=useState(20);
  const [selected,setSelected]=useState<string|null>(null);
  const [recording,setRecording]=useState(false);
  const [amount,setAmount]=useState("");
  const [adjustment,setAdjustment]=useState("0");
  const [reference,setReference]=useState("");
  const query=useQuery({
    queryKey:[...settlementsKey,connectionId,page,size],queryFn:({signal})=>getSettlements(connectionId,page,size,signal),
  });
  const row=query.data?.items.find((item)=>item.id===selected);
  const currency=row?.amounts.currency??"PEN";
  const save=useMutation({
    mutationFn:(input:SettlementInput)=>confirmSettlement(connectionId,selected!,input),
    onSuccess:()=>{void refreshQueriesAfterWrite(client,[settlementsKey]);setRecording(false);},
  });
  function review(entry:SettlementEntry) {
    save.reset();setSelected(entry.id);setRecording(false);setReference("");setAdjustment("0");
    setAmount(entry.estimatedMinor===null?"":(entry.estimatedMinor/100).toFixed(2));
  }
  const confirmedAmount=asMinor(amount),adjusted=asMinor(adjustment);
  const valid=confirmedAmount!==null&&confirmedAmount>=0&&adjusted!==null&&Boolean(reference.trim())&&
    (row?.estimatedMinor==null||confirmedAmount===row.estimatedMinor+adjusted);
  const columns=["Pedido","Comisión","Pendiente","Estado","Acciones"];
  const breakdown=row?[
    ["Total pagado por cliente",row.amounts.totalMinor],
    ["Cobro del restaurante",row.amounts.restaurantCollectMinor],
    ["Comisión",row.amounts.commissionMinor],
    ["Impuesto de comisión",row.amounts.commissionTaxMinor],
    ["Neto informado del restaurante",row.amounts.restaurantReceivableMinor],
    [row.platformOwes?"La plataforma te debe":"Debes a la plataforma",row.recorded?0:row.estimatedMinor],
    ["Importe confirmado",row.recorded?.confirmedMinor],
    ["Ajuste",row.recorded?.adjustmentMinor],
  ] as const:[];
  return <Modal title="Liquidaciones" size="lg" onClose={close} busy={save.isPending}>
    <ModalBody>
      <p><strong>{companyName}</strong></p>
      {row ? <>
        <p><strong>{row.orderCode}</strong> · {day(row.receivedAt)}</p>
        <DataTable label="Detalle de platos">
          <thead><tr><th>Plato</th><th>Cantidad</th><th>Precio local de referencia</th><th>Venta externa</th></tr></thead>
          <tbody>{row.lines.map((line,index)=><tr key={index}>
            <td>{row.productNames[index]||"Plato"}</td><td>{line.quantity}</td>
            <td>{display(row.productLocalPrices?.[index],currency)}</td><td>{display(line.unitMinor,currency)}</td>
          </tr>)}</tbody>
        </DataTable>
        <dl>{breakdown.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{display(value,currency)}</dd></div>)}</dl>
        {row.recorded&&<p>Referencia de liquidación <strong>{row.recorded.reference}</strong></p>}
        {recording&&<>
          <FormField label={"Importe confirmado ("+currency+")"}>
            <Input inputMode="decimal" value={amount} onChange={(event)=>setAmount(event.target.value)}/>
          </FormField>
          <FormField label={"Ajuste ("+currency+")"} optional>
            <Input inputMode="decimal" value={adjustment} onChange={(event)=>setAdjustment(event.target.value)}/>
          </FormField>
          <FormField label="Referencia de liquidación" help="Identifica el pago o la conciliación confirmada.">
            <Input maxLength={120} value={reference} onChange={(event)=>setReference(event.target.value)}/>
          </FormField>
        </>}
        {save.error&&<InlineNotice tone="danger">{save.error.message}</InlineNotice>}
      </> : query.isPending?<TableSkeleton columns={columns} label="Cargando liquidaciones"/>
        : query.isError?<ErrorState title="No pudimos cargar las liquidaciones" text={query.error.message}
          onRetry={()=>void query.refetch()} retrying={query.isFetching}/>
        : !query.data.items.length?<EmptyState icon="receipt" title="Aún no hay pedidos para liquidar"/>
        : <>
          <DataTable label="Liquidaciones de delivery"><thead><tr>{columns.map((label)=><th key={label}>{label}</th>)}</tr></thead>
            <tbody>{query.data.items.map((entry)=><tr key={entry.id}>
              <td><strong>{entry.orderCode}</strong><small>{day(entry.receivedAt)}</small></td>
              <td>{display(entry.amounts.commissionMinor,entry.amounts.currency)}</td>
              <td>{display(entry.recorded?0:entry.estimatedMinor,entry.amounts.currency)}{!entry.recorded&&<small>{entry.platformOwes?"Te deben":"Debes"}</small>}</td>
              <td><Status tone={entry.recorded?"green":"orange"}>{entry.recorded?"Liquidado":"Pendiente"}</Status></td>
              <td><Button kind="secondary" onClick={()=>review(entry)}>Ver detalle</Button></td>
            </tr>)}</tbody>
          </DataTable>
          <Pagination page={page} size={size} total={query.data.total} onPage={setPage} onSize={(value)=>{setSize(value);setPage(1)}}/>
        </>}
    </ModalBody>
    <ModalFooter>
      {row ? <>
        <Button action="back" disabled={save.isPending} onClick={()=>{save.reset();if(recording)setRecording(false);else setSelected(null)}}>Anterior</Button>
        {canConfirm&&!row.recorded&&<Button disabled={save.isPending||recording&&!valid}
          onClick={()=>recording&&confirmedAmount!==null&&adjusted!==null?save.mutate({currency,confirmedMinor:confirmedAmount,adjustmentMinor:adjusted,reference:reference.trim()}):setRecording(true)}>
          {recording?"Guardar liquidación":"Registrar liquidación"}
        </Button>}
      </>:<ModalCancel label="Cerrar"/>}
    </ModalFooter>
  </Modal>;
}
