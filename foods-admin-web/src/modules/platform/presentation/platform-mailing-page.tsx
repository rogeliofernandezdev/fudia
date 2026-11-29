"use client";
import {DataTable} from "@/design-system/data-table";
import {useState} from "react";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {ConfirmDialog,EmptyState,ErrorState,Icon,InlineNotice,PageHeader,Pagination,RowActionButton,SearchField,Select,Status,TableSkeleton} from "@/design-system";
import {useFeedback,useSession} from "@/providers";
import {formatRegionalDateTime} from "@/shared/i18n/regional-format";
import type {MailingMessage,MailingSetting,MailingSettings} from "../domain/types";
import {listMailingMessages,listMailingSettings,setMailingSettingActive} from "../infrastructure/platform-api";

const columns=["Tipo","Descripción","Estado","Acciones"];
const messageColumns=["Tipo","Destinatario","Asunto","Estado","Intentos","Enviado"];
const typeLabels:Record<string,string>={signup:"Registro de usuario",password_recovery:"Recuperación de contraseña",ops_alert:"Alertas operativas"};
const statusMeta:Record<MailingMessage["status"],{label:string;tone:"orange"|"green"|"gray"}>={
  pending:{label:"Pendiente",tone:"orange"},
  delivered:{label:"Entregado",tone:"green"},
  dead:{label:"Agotado",tone:"gray"},
};

export function PlatformMailingPage(){
  const{notify}=useFeedback();
  const{location}=useSession();
  const client=useQueryClient();
  const settings=useQuery({queryKey:["platform-mailing-settings"],queryFn:listMailingSettings,staleTime:0,refetchOnWindowFocus:false});
  const[q,setQ]=useState("");
  const[status,setStatus]=useState("");
  const[page,setPage]=useState(1);
  const[size,setSize]=useState(10);
  const messages=useQuery({queryKey:["platform-mailing-messages",q,status,page,size],queryFn:()=>listMailingMessages({q,status,page,pageSize:size}),staleTime:0,refetchOnWindowFocus:false});
  const[target,setTarget]=useState<MailingSetting|null>(null);
  const toggle=useMutation({
    mutationFn:(item:MailingSetting)=>setMailingSettingActive(item.type,!item.active),
    onSuccess:(_,item)=>{
      setTarget(null);
      void client.invalidateQueries({queryKey:["platform-mailing-settings"]});
      notify({tone:"success",title:item.active?"Tipo desactivado":"Tipo activado",message:item.active?`Los correos de «${item.label}» dejaron de enviarse.`:`Los correos de «${item.label}» volverán a enviarse.`});
    },
    onError:e=>notify({tone:"danger",title:"No se pudo actualizar",message:e.message}),
  });
  const typeLabel=(value:string)=>typeLabels[value]??value;
  const date=(value:string)=>formatRegionalDateTime(value,{country:location?.country,timeZone:location?.timezone},{dateStyle:"short",timeStyle:"short"});
  const items=settings.data?.items??[];
  const rows=messages.data?.items??[];

  return <>
    <PageHeader title="Correos" description="Tipos de correo de la plataforma con activación por tipo y bandeja de envíos para verificar la entrega."/>
    {settings.isError&&<ErrorState title="No pudimos cargar los tipos de correo" text={settings.error.message} onRetry={()=>void settings.refetch()} retrying={settings.isFetching}/>}
    {settings.data&&!settings.data.enabled&&<InlineNotice tone="warning" title="Envío deshabilitado">
      El servidor no está enviando correos: {settings.data.transport}. Los switches se guardan igual y se aplicarán cuando el transporte se active.
    </InlineNotice>}
    <section className="panel management standardized-management platform-mailing-panel" aria-label="Tipos de correo">
      {settings.isLoading?<TableSkeleton columns={columns} rows={3} label="Cargando tipos de correo"/>:
        <DataTable label="Tipos de correo de la plataforma" containerClassName="hover-scroll">
          <thead><tr>{columns.map(column=><th key={column}>{column}</th>)}</tr></thead>
          <tbody>{items.map((item,index)=><tr className={index%2?"alternate":""} key={item.type}>
            <td><span className={`row-icon r${index%3}`}><Icon name="mail" size={18}/></span><b>{item.label}</b></td>
            <td>{item.description}</td>
            <td><Status active={item.active}>{item.active?"Activo":"Inactivo"}</Status></td>
            <td><div className="table-actions"><RowActionButton action={item.active?"deactivate":"activate"} stateLabel={`Estado de ${item.label}`} disabled={toggle.isPending} onClick={()=>setTarget(item)}/></div></td>
          </tr>)}</tbody>
        </DataTable>}
    </section>

    <section className="panel management standardized-management platform-mailing-messages" aria-label="Correos enviados">
      <div className="toolbar">
        <SearchField value={q} onChange={event=>{setQ(event.target.value);setPage(1)}} placeholder="Buscar destinatario o asunto…" label="Buscar correos"/>
        <Select chip aria-label="Filtrar por estado de envío" value={status} onChange={event=>{setStatus(event.target.value);setPage(1)}}>
          <option value="">Todos los estados</option>
          <option value="pending">Pendiente</option>
          <option value="delivered">Entregado</option>
          <option value="dead">Agotado</option>
        </Select>
      </div>
      {messages.isLoading?<TableSkeleton columns={messageColumns} label="Cargando correos"/>:
        messages.isError?<ErrorState title="No pudimos cargar los correos" text={messages.error.message} onRetry={()=>void messages.refetch()} retrying={messages.isFetching}/>:
        !rows.length?(q||status?<EmptyState icon="search" title="Sin coincidencias" text="Ajusta la búsqueda o el estado para ver otros correos."/>:<EmptyState icon="mail" title="Aún no hay correos" text="Los correos de registro y las alertas operativas aparecerán aquí cuando se envíen."/>):
        <DataTable label="Correos enviados por la plataforma" containerClassName="hover-scroll">
          <thead><tr>{messageColumns.map(column=><th key={column}>{column}</th>)}</tr></thead>
          <tbody>{rows.map((item,index)=><tr className={index%2?"alternate":""} key={item.id}>
            <td><span className={`row-icon r${index%3}`}><Icon name="mail" size={18}/></span><b>{typeLabel(item.type)}</b></td>
            <td>{item.recipient}</td>
            <td>{item.subject}</td>
            <td><Status tone={statusMeta[item.status].tone}>{statusMeta[item.status].label}</Status></td>
            <td>{item.attempts}</td>
            <td><time dateTime={item.deliveredAt??item.createdAt}>{item.deliveredAt?date(item.deliveredAt):date(item.createdAt)}</time></td>
          </tr>)}</tbody>
        </DataTable>}
      {!messages.isLoading&&!messages.isError&&<Pagination page={page} size={size} total={messages.data?.total??0} onPage={setPage} onSize={value=>{setSize(value);setPage(1)}}/>}
    </section>

    <ConfirmDialog open={Boolean(target)} title={target?.active?"¿Desactivar el tipo de correo?":"¿Activar el tipo de correo?"}
      description={target?`${target.active?"Dejarán de enviarse":"Volverán a enviarse"} los correos de «${target.label}». El kill-switch del servidor puede seguir deshabilitando el envío completo.`:""}
      tone={target?.active?"danger":"success"}
      confirmLabel={target?.active?"Desactivar":"Activar"}
      pending={toggle.isPending}
      onCancel={()=>setTarget(null)}
      onConfirm={()=>target&&toggle.mutate(target)}/>
  </>;
}

export type {MailingSettings};
