"use client";
import {EmptyState,ErrorState,RemoteModalSkeleton,ModalHeader} from "@/design-system";
import {Dialog} from "@/design-system/dialog";
import {useQuery} from "@tanstack/react-query";
import {useSession} from "@/providers";
import {getTipWorkspace} from "../../tips";
import {useCashReport} from "../application/use-cash-report";
import type {CashShift,CloseCashShiftDraft} from "../domain/types";
import {CloseCashShiftDialog} from "./cash-dialogs";
import "./cash-report.css";

export function CashClosingDialog({shift,busy,currency,formatMoney,close,save,referenceError,retryReference}:{referenceError?:string;retryReference?:()=>void;shift:CashShift;busy:boolean;currency:string;formatMoney:(value:number)=>string;close:()=>void;save:(draft:CloseCashShiftDraft,operationKey:string)=>Promise<void>}){
 const{organization,location,user}=useSession();
 const tips=useQuery({queryKey:["cash-tips",organization?.id,location?.id,user?.id,shift.id],queryFn:()=>getTipWorkspace(shift.id),retry:false,meta:{live:["cash","payments"],liveThrottle:5000,poll:shift.status==="closed"?false:30000}});
 const blind=shift.blindClose&&!shift.expectedVisible;
 const report=useCashReport(shift.id,!blind);
 if(tips.isLoading||(!blind&&report.isLoading))return <RemoteModalSkeleton className="cash-close-modal" label="Cargando resumen para cerrar caja" rows={6} title={<>{"Cerrar turno"} · {shift.cashRegisterName}</>} close={close}/>;
 if(((!blind&&!report.data)||!tips.data)&&(shift.status==="closed"||tips.isError||(!blind&&(report.isError||report.data?.shift.status==="closed"))))return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal cash-close-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="cash-close-error-title">

  <ModalHeader title={<>{"Cerrar turno"} · {shift.cashRegisterName}</>} titleId="cash-close-error-title" onClose={close} closeLabel="Cerrar"/>
  {tips.isError||report.isError
   ?<ErrorState title="No pudimos cargar el resumen" text={tips.error?.message??report.error?.message??"No pudimos cargar el cierre."} retrying={tips.isFetching||report.isFetching} onRetry={()=>{void tips.refetch();void report.refetch();}}/>
   :<EmptyState icon="lock" title="Este turno ya está cerrado" text="Consulta su informe desde Turnos. No vuelvas a registrar el cierre."/>}
 </Dialog></div>;
 if(!blind&&!report.data)return null;
 return <CloseCashShiftDialog referenceError={referenceError||tips.error?.message||(!blind?report.error?.message:undefined)} retryReference={()=>{retryReference?.();void tips.refetch();if(!blind)void report.refetch();}} tipWorkspace={tips.data} shift={shift.status==="closed"?shift:report.data?.shift??shift} report={blind?undefined:report.data} busy={busy} currency={currency} formatMoney={formatMoney} close={close} save={save}/>;
}
