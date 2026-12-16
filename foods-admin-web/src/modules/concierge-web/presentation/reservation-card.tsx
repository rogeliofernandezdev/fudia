import {IconCalendarCheck,IconMapPin,IconNote,IconUsers,IconX} from "@tabler/icons-react";
import {Status} from "@/design-system";
import {reservationStatus} from "@/shared/reservation-status";
import {formatRegionalCalendarDate,formatRegionalDateTime,formatRegionalNumber} from "@/shared/i18n/regional-format";
import type {ChatReservation,ChatReservationPreview} from "../domain/types";
import "./reservation-card.css";

type Props={reservation:ChatReservation;createdAt:number;preview?:false}|{
  reservation:ChatReservationPreview["details"];preview:true;automatic:boolean;busy:boolean;
  onConfirm:()=>void;onModify:()=>void;onClose:()=>void;
};

/** El resumen y el recibo comparten el marco de Tu pedido y los datos del backend. */
export function ReservationCard(props:Props){
  const reservation=props.reservation;
  const status="status" in reservation?reservationStatus[reservation.status]:null;
  const confirmed="status" in reservation&&reservation.status==="confirmed";
  const calendar=(date:string,options:Intl.DateTimeFormatOptions)=>formatRegionalCalendarDate(date,reservation.country,options);
  const amount=formatRegionalNumber(Number(reservation.depositAmount),reservation.country,{minimumFractionDigits:reservation.currencyDecimals,maximumFractionDigits:reservation.currencyDecimals});
  const money=reservation.currencyPosition==="after"?`${amount} ${reservation.currencySymbol}`:`${reservation.currencySymbol} ${amount}`;
  const hasDeposit=Number(reservation.depositAmount)>0;
  return <article className="chat-reservation" aria-label={props.preview?"Detalle para confirmar reserva":confirmed?"Reserva confirmada":"Reserva pendiente de confirmación"}>
    <header className="chat-reservation-heading"><span className="chat-reservation-mark"><IconCalendarCheck size={22} aria-hidden="true"/></span><h3>Tu reserva</h3>{props.preview?<button type="button" className="restaurant-chat-icon" aria-label="Ocultar reserva" onClick={props.onClose}><IconX size={20}/></button>:status&&<Status tone={status.tone}>{status.label}</Status>}</header>
    <div className="chat-reservation-schedule"><div className="chat-reservation-calendar"><b>{calendar(reservation.date,{day:"numeric"})}</b><span>{calendar(reservation.date,{month:"short"})}</span></div><div className="chat-reservation-hours"><span>{calendar(reservation.date,{weekday:"long"})} · {reservation.date.slice(0,4)}</span><strong>{reservation.time} – {reservation.endTime}</strong><small>Hora del local · {reservation.durationMinutes} minutos{reservation.endDate!==reservation.date?` · hasta el ${calendar(reservation.endDate,{day:"numeric",month:"long"})}`:""}</small></div></div>
    <div className="chat-reservation-body">
      <div className="chat-reservation-venue"><strong>{reservation.organizationName}</strong><p><IconMapPin size={15} aria-hidden="true"/><span>{reservation.locationName}{reservation.locationAddress?` · ${reservation.locationAddress}`:""}</span></p></div>
      <dl className="chat-reservation-facts"><div className="chat-reservation-wide"><dt>A nombre de</dt><dd>{reservation.customerName}</dd></div><div><dt><IconUsers size={14} aria-hidden="true"/>Personas</dt><dd>{reservation.guests} {reservation.guests===1?"persona":"personas"}</dd></div><div><dt>Celular de contacto</dt><dd>{reservation.customerPhone.startsWith("+")?reservation.customerPhone:`+${reservation.customerPhone}`}</dd></div>{"tableName" in reservation&&<div className="chat-reservation-wide"><dt>Mesa</dt><dd>{reservation.tableName}{reservation.tableZone&&<small>{reservation.tableZone}</small>}</dd></div>}</dl>
      {reservation.notes&&<div className="chat-reservation-notes"><IconNote size={16} aria-hidden="true"/><p>{reservation.notes}</p></div>}
      <div className="chat-reservation-policy"><div><span>Garantía</span><strong>{hasDeposit?money:"Sin garantía"}</strong></div>{hasDeposit&&<p>Por cobrar en el local. El chat no registra un pago.</p>}<p>Tolerancia {reservation.toleranceMinutes} min o su reserva se cancelará automáticamente.</p></div>
      {props.preview?<><p className="chat-reservation-hint">{props.automatic?"La reserva se confirmará automáticamente si la mesa sigue disponible.":"El local debe confirmar la reserva antes de tu visita."}</p><div className="chat-reservation-actions"><button type="button" className="restaurant-chat-primary" disabled={props.busy} onClick={props.onConfirm}>{props.busy?"Confirmando…":"Confirmar reserva"}</button><button type="button" className="chat-reservation-modify" disabled={props.busy} onClick={props.onModify}>Modificar datos</button></div></>:<footer className="chat-reservation-footer"><p><strong>Tu reserva se realizó con éxito.</strong> {confirmed?"Tu mesa quedó reservada. Te esperamos.":"El local revisará tu reserva y debe confirmarla antes de tu visita."}{reservation.locationPhone&&<> Para cambios o consultas: <span>{reservation.locationPhone}</span>.</>}</p><time dateTime={new Date(props.createdAt*1000).toISOString()}>{formatRegionalDateTime(new Date(props.createdAt*1000).toISOString(),{country:reservation.country,timeZone:reservation.timezone},{hour:"2-digit",minute:"2-digit"})}</time></footer>}
    </div>
  </article>;
}
