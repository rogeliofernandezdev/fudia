"use client";
import {Dialog} from "@/design-system/dialog";
import {Button,DetailContact,DetailHero,DetailTimeline,Icon,IconTile,ModalFooter,ModalHeader,Status,Tag,type DetailStep,type IconTileTone} from "@/design-system";
import {parseReservationDate} from "../domain/reservation-schema";
import type {Reservation,ReservationStatus} from "../domain/types";
import {reservationToleranceLabel} from "../domain/reservation-clock";
import {useReservationClock} from "./use-reservation-clock";
import type {ServerClock} from "@/shared/time/server-clock";

export type ReservationStatusMeta={label:string;tone:"green"|"blue"|"sky"|"orange"|"red"|"gray"};
export type ReservationDetailActions={
  onConfirm?:()=>void;
  onSeat?:()=>void;
  onChargeDeposit?:()=>void;
  onRefundDeposit?:()=>void;
  onEdit?:()=>void;
  onCancel?:()=>void;
};

/** Agrupa celulares peruanos (+51 9XX XXX XXX o 9XX XXX XXX) para facilitar su lectura. */
function formatReservationPhone(phone:string){
  const compact=phone.replace(/[\s-]+/g,"");
  const peru=/^(\+?51)?(9\d{2})(\d{3})(\d{3})$/.exec(compact);
  if(!peru)return phone.trim();
  return `${peru[1]?`+${peru[1].replace("+","")} `:""}${peru[2]} ${peru[3]} ${peru[4]}`;
}

function addMinutesIso(startsAt:string,minutes:number){
  const parsed=parseReservationDate(startsAt).getTime();
  return Number.isNaN(parsed)?"":new Date(parsed+minutes*60000).toISOString();
}

function depositPresentation(reservation:Reservation):{
  cardTone:"brand"|"warning"|"warning-muted"|"primary"|"neutral";
  tileTone:IconTileTone;
  tileIcon:"wallet"|"undo";
  vivid:boolean;
  summary:string;
}{
  const closed=reservation.status==="no_show"||reservation.status==="cancelled";
  switch(reservation.depositStatus){
    case "pending":
      return closed
        ?{cardTone:"warning-muted",tileTone:"warning",tileIcon:"wallet",vivid:false,summary:"No se llegó a cobrar"}
        :{cardTone:"warning",tileTone:"warning",tileIcon:"wallet",vivid:true,summary:"Pendiente de cobro en Caja"};
    case "paid":
      return {cardTone:"brand",tileTone:"brand",tileIcon:"wallet",vivid:true,summary:"Cobrada · se descontará de la cuenta"};
    case "applied":
      return {cardTone:"brand",tileTone:"brand",tileIcon:"wallet",vivid:true,summary:"Descontada de la cuenta"};
    case "retained":
      return {cardTone:"warning",tileTone:"warning",tileIcon:"wallet",vivid:true,summary:"Retenida en el local"};
    case "refunded":
      return {cardTone:"primary",tileTone:"primary",tileIcon:"undo",vivid:false,summary:"Devuelta al cliente"};
    default:
      return {cardTone:"neutral",tileTone:"neutral",tileIcon:"wallet",vivid:false,summary:"Sin garantía"};
  }
}

function timelineOutcomeTone(reservation:Reservation):"brand"|"warning"|"danger"|""{
  if(reservation.status==="attended")return "brand";
  if(reservation.status==="no_show"&&reservation.expired)return "warning";
  if(reservation.status==="cancelled"||reservation.status==="no_show")return "danger";
  return "";
}

function buildTimeline(
  reservation:Reservation,
  waitUntil:string,
  waitTime:string,
  formatMoney:(value:number)=>string,
  formatDate:(value:string)=>string,
):DetailStep[]{
  const steps:DetailStep[]=[];
  const createdTime=reservation.createdAt?formatDate(reservation.createdAt):"";
  steps.push({
    key:"created",
    icon:"calendar",
    state:"done",
    title:"Reserva registrada",
    time:createdTime&&createdTime!=="—"?createdTime:undefined,
    description:[
      reservation.createdByName?`Por ${reservation.createdByName}`:"",
      `Agendada para ${formatDate(reservation.startsAt)}`,
      reservation.tableName||"",
    ].filter(Boolean).join(" · "),
  });

  const depositCharged=Boolean(reservation.depositPaidAt)||["paid","applied","retained","refunded"].includes(reservation.depositStatus);
  if(depositCharged&&Number(reservation.depositAmount)>0){
    const paidTime=reservation.depositPaidAt?formatDate(reservation.depositPaidAt):"";
    steps.push({
      key:"deposit-paid",
      icon:"wallet",
      state:"done",
      title:"Garantía cobrada",
      time:paidTime&&paidTime!=="—"?paidTime:undefined,
      description:[
        reservation.depositMethodName,
        reservation.depositRegisterName,
        reservation.depositReference?`Op. ${reservation.depositReference}`:"",
        reservation.depositPaidByName?`Por ${reservation.depositPaidByName}`:"",
      ].filter(Boolean).join(" · ")||undefined,
      aside:formatMoney(Number(reservation.depositAmount)),
    });
  }

  const updatedTime=reservation.updatedAt?formatDate(reservation.updatedAt):"";
  switch(reservation.status){
    case "pending":
      steps.push({
        key:"pending",
        icon:"clock",
        state:"current",
        title:"Pendiente de confirmación",
        description:waitTime!=="—"
          ?`Tolerancia de ${reservation.toleranceMinutes} min (espera hasta las ${waitTime}).`
          :`Tolerancia de ${reservation.toleranceMinutes} min.`,
      });
      break;
    case "confirmed":
      steps.push({
        key:"confirmed",
        icon:"check",
        state:"done",
        title:"Reserva confirmada",
        description:reservation.tableName?`Mesa reservada: ${reservation.tableName}.`:"Mesa pendiente de asignar.",
      });
      steps.push({
        key:"awaiting",
        icon:"clock",
        state:"current",
        title:"Esperando llegada",
        description:waitTime!=="—"
          ?`Espera hasta las ${waitTime} (${reservation.toleranceMinutes} min de tolerancia).`
          :`Tolerancia de ${reservation.toleranceMinutes} min.`,
      });
      break;
    case "seated":
      steps.push({
        key:"seated",
        icon:"tables",
        state:"current",
        title:"En mesa",
        description:[
          reservation.tableName||"Mesa asignada",
          reservation.orderCode?`Cuenta ${reservation.orderCode}`:"Sin comanda abierta aún",
        ].filter(Boolean).join(" · "),
        aside:reservation.orderTotal&&Number(reservation.orderTotal)>0?formatMoney(Number(reservation.orderTotal)):undefined,
      });
      break;
    case "attended":
      steps.push({
        key:"attended",
        icon:"circleCheck",
        state:"done",
        title:"Asistió y completó su cuenta",
        time:updatedTime&&updatedTime!=="—"?updatedTime:undefined,
        description:[
          reservation.tableName,
          reservation.orderCode?`Cuenta ${reservation.orderCode}`:"",
        ].filter(Boolean).join(" · ")||undefined,
        aside:reservation.orderTotal&&Number(reservation.orderTotal)>0?formatMoney(Number(reservation.orderTotal)):undefined,
      });
      break;
    case "no_show":{
      const expiredTime=reservation.expiredAt?formatDate(reservation.expiredAt):(waitUntil?formatDate(waitUntil):"");
      steps.push({
        key:"no-show",
        icon:reservation.expired?"clock":"close",
        state:"done",
        title:reservation.expired?"Cancelada automáticamente":"Marcada como no asistió",
        time:reservation.expired?(expiredTime&&expiredTime!=="—"?expiredTime:undefined):(updatedTime&&updatedTime!=="—"?updatedTime:undefined),
        description:reservation.expired
          ?`Venció la tolerancia de ${reservation.toleranceMinutes} min sin registro de llegada.`
          :"El cliente no asistió a la reserva.",
      });
      break;
    }
    case "cancelled":{
      const resolution=reservation.depositStatus==="retained"
        ?`Garantía retenida${reservation.depositDocument?` · ${reservation.depositDocument}`:""}.`
        :reservation.depositStatus==="refunded"
          ?"Garantía devuelta al cliente."
          :"Cancelada antes de ubicarse en mesa.";
      steps.push({
        key:"cancelled",
        icon:"close",
        state:"done",
        title:"Reserva cancelada",
        time:updatedTime&&updatedTime!=="—"?updatedTime:undefined,
        description:resolution,
      });
      break;
    }
  }

  if(reservation.depositStatus==="refunded"&&reservation.depositRefundedAt){
    const refundedTime=formatDate(reservation.depositRefundedAt);
    steps.push({
      key:"deposit-refunded",
      icon:"undo",
      state:"done",
      title:"Garantía devuelta",
      time:refundedTime&&refundedTime!=="—"?refundedTime:undefined,
      description:"Devolución registrada desde Caja.",
      aside:formatMoney(Number(reservation.depositAmount)),
    });
  }

  return steps;
}

/**
 * Detalle completo de una reserva: resumen de cita con iconos de la paleta FudIA,
 * contacto accionable, garantía y cuenta vinculada con acentos semánticos, notas
 * y seguimiento en línea de tiempo. En reservas cerradas es solo lectura (sin footer).
 */
export function ReservationDetailDialog({
  reservation,
  status,
  waitUntil,
  formatMoney,
  formatDate,
  formatTime,
  actions,
  editReadOnly=false,
  clock,
  close,
}:{
  reservation:Reservation;
  status:ReservationStatusMeta;
  waitUntil:string;
  formatMoney:(value:number)=>string;
  formatDate:(value:string)=>string;
  formatTime:(value:string)=>string;
  actions?:ReservationDetailActions;
  editReadOnly?:boolean;
  clock?:ServerClock;
  close:()=>void;
}){
  const now=useReservationClock([reservation],clock);
  const toleranceLabel=reservationToleranceLabel(reservation,now);
  const rawPhone=reservation.customerPhone.trim();
  const formattedPhone=rawPhone?formatReservationPhone(rawPhone):"";
  const notes=reservation.notes.trim();
  const endIso=addMinutesIso(reservation.startsAt,reservation.durationMinutes);
  const endTime=endIso?formatTime(endIso):"";
  const waitTime=formatTime(waitUntil);
  const scheduleMeta=endTime&&endTime!=="—"?`${formatDate(reservation.startsAt)} – ${endTime}`:formatDate(reservation.startsAt);
  const toleranceSub=waitTime!=="—"?(
    reservation.expired?`Venció ${waitTime}`
      :reservation.status==="pending"||reservation.status==="confirmed"?`Espera hasta ${waitTime}`
        :`Límite ${waitTime}`
  ):"";
  const tableSub=[reservation.tableZone,reservation.tableSeats?`${reservation.tableSeats} sillas`:""].filter(Boolean).join(" · ")
    ||(reservation.tableName?"Asignada":"Sin asignar");
  const createdLabel=reservation.createdAt?formatDate(reservation.createdAt):"";
  const registrationDetail=[
    reservation.createdByName?`Registrada por ${reservation.createdByName}`:createdLabel&&createdLabel!=="—"?"Registrada":"",
    createdLabel&&createdLabel!=="—"?createdLabel:"",
  ].filter(Boolean).join(" · ");

  const hasDeposit=reservation.depositStatus!=="none"&&Number(reservation.depositAmount)>0;
  const deposit=depositPresentation(reservation);
  const depositMeta=[
    reservation.depositMethodName?{label:"Medio",value:reservation.depositMethodName}:null,
    reservation.depositRegisterName?{label:"Caja",value:reservation.depositRegisterName}:null,
    reservation.depositReference?{label:"Operación",value:reservation.depositReference}:null,
    reservation.depositPaidByName?{label:"Cobrada por",value:reservation.depositPaidByName}:null,
  ].filter((entry):entry is {label:string;value:string}=>Boolean(entry));

  const timeline=buildTimeline(reservation,waitUntil,waitTime,formatMoney,formatDate);
  const outcomeTone=timelineOutcomeTone(reservation);

  const canConfirm=Boolean(actions?.onConfirm&&reservation.status==="pending");
  const canSeat=Boolean(actions?.onSeat&&reservation.status==="confirmed");
  const canCharge=Boolean(actions?.onChargeDeposit&&reservation.depositStatus==="pending"&&["pending","confirmed"].includes(reservation.status));
  const canRefund=Boolean(actions?.onRefundDeposit&&(reservation.status==="seated"||reservation.status==="attended")&&reservation.depositStatus==="paid");
  const canEdit=Boolean(actions?.onEdit&&["pending","confirmed"].includes(reservation.status));
  const canCancel=Boolean(actions?.onCancel&&["pending","confirmed"].includes(reservation.status));
  const hasFooter=canConfirm||canSeat||canCharge||canRefund||canEdit||canCancel;

  return <div className="modal-backdrop modal-overlay-in" role="presentation">
    <Dialog onResponseClose={close} className="crud-modal reservation-detail modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="reservation-detail-title">
      <ModalHeader title="Detalle de reserva" titleId="reservation-detail-title" onClose={close} closeLabel="Cerrar"/>
      <div className="reservation-detail-body">
        <DetailHero
          title={reservation.customerName}
          status={<Status tone={status.tone}>{status.label}</Status>}
          meta={<span className="reservation-detail-meta"><Icon name="calendar" size={14}/><span>{scheduleMeta}</span></span>}
        />

        {editReadOnly&&<p className="reservation-edit-rule"><Icon name="lock" size={16}/><span>Datos de solo lectura. Solo se editan reservas pendientes o confirmadas antes de su hora de inicio.</span></p>}
        <section className="reservation-detail-metrics" aria-label="Resumen de la cita">
          <dl>
            <div className="is-table">
              <dt><IconTile name="tables" tone="primary" size="sm"/><span>Mesa</span></dt>
              <dd>{reservation.tableName||"Por asignar"}<small>{tableSub}</small></dd>
            </div>
            <div className="is-guests">
              <dt><IconTile name="users" tone="brand" size="sm"/><span>Personas</span></dt>
              <dd>{reservation.guests} {reservation.guests===1?"persona":"personas"}<small>Duración: {reservation.durationMinutes} min</small></dd>
            </div>
            <div className={reservation.expired?"is-expired":"is-tolerance"}>
              <dt><IconTile name="clock" tone={reservation.expired?"warning":"sky"} size="sm"/><span>Tolerancia</span></dt>
              <dd>{toleranceLabel||`${reservation.toleranceMinutes} min`}{toleranceSub&&<small>{toleranceSub}</small>}</dd>
            </div>
          </dl>
        </section>

        <DetailContact
          icon={rawPhone?"phone":"user"}
          tone={rawPhone?"teal":"neutral"}
          name={formattedPhone||"Sin teléfono registrado"}
          detail={registrationDetail||undefined}
          actions={rawPhone?<a className="button secondary" href={`tel:${rawPhone.replace(/[\s-]+/g,"")}`} aria-label={`Llamar a ${reservation.customerName}`}><Icon name="phone" size={16}/><span>Llamar</span></a>:undefined}
        />

        <section className={`reservation-detail-card${hasDeposit?` is-${deposit.cardTone}`:" is-empty"}`} aria-label="Garantía">
          {hasDeposit?<>
            <div className="reservation-detail-card-head">
              <IconTile name={deposit.tileIcon} tone={deposit.tileTone} appearance={deposit.vivid?"vivid":"soft"}/>
              <div className="reservation-detail-card-copy">
                <b>Garantía</b>
                <small>{deposit.summary}</small>
              </div>
              <strong className="reservation-detail-amount">{formatMoney(Number(reservation.depositAmount))}</strong>
            </div>
            {(depositMeta.length>0||reservation.depositDocument)&&<div className="reservation-detail-card-meta">
              {depositMeta.map(entry=><span key={entry.label}><em>{entry.label}:</em> {entry.value}</span>)}
              {reservation.depositDocument&&<Tag icon="receipt">{reservation.depositDocument}</Tag>}
            </div>}
          </>
          :<p className="reservation-detail-card-empty"><IconTile name="wallet" tone="neutral" size="sm"/><span>Sin garantía configurada para esta reserva.</span></p>}
        </section>

        {reservation.orderCode&&<section className="reservation-detail-card is-primary" aria-label="Cuenta vinculada">
          <div className="reservation-detail-card-head">
            <IconTile name="receipt" tone="primary" appearance="vivid"/>
            <div className="reservation-detail-card-copy">
              <b>{reservation.orderCode}</b>
              <small>{reservation.status==="attended"?"Cuenta finalizada":"Cuenta abierta en salón"}</small>
            </div>
            {reservation.orderTotal&&Number(reservation.orderTotal)>0&&<strong className="reservation-detail-amount">{formatMoney(Number(reservation.orderTotal))}</strong>}
          </div>
        </section>}

        {notes&&<section className="modal-detail-notes reservation-detail-notes-box" aria-labelledby="reservation-detail-notes-title">
          <IconTile name="edit" tone="indigo" size="sm"/>
          <div>
            <h3 id="reservation-detail-notes-title">Notas de la reserva</h3>
            <p>{notes}</p>
          </div>
        </section>}

        <section className={`reservation-detail-section${outcomeTone?` outcome-${outcomeTone}`:""}`}>
          <h3 className="modal-section-title modal-section-rule">Seguimiento</h3>
          <DetailTimeline label="Seguimiento de la reserva" steps={timeline}/>
        </section>
      </div>

      {hasFooter&&<ModalFooter>
        <div className="modal-action-layout" role="group" aria-label="Acciones de la reserva">
          {(canCancel||canEdit||canCharge||canRefund)&&<div className="modal-action-subgroup">
            {canCancel&&<Button action="cancel-record" onClick={actions?.onCancel}>Cancelar</Button>}
            {canEdit&&<Button kind="secondary" icon="edit" onClick={actions?.onEdit}>Editar</Button>}
            {canCharge&&<Button kind="secondary" icon="wallet" onClick={actions?.onChargeDeposit}>Cobrar garantía</Button>}
            {canRefund&&<Button kind="secondary" icon="undo" onClick={actions?.onRefundDeposit}>Devolver garantía</Button>}
          </div>}
          {canConfirm&&<Button icon="check" className="modal-action-main" onClick={actions?.onConfirm}>Confirmar</Button>}
          {canSeat&&<Button icon="tables" className="modal-action-main" onClick={actions?.onSeat}>Ubicar en mesa</Button>}
        </div>
      </ModalFooter>}
    </Dialog>
  </div>;
}

export type ReservationStatusMap=Record<ReservationStatus,ReservationStatusMeta>;
