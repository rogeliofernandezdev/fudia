"use client";

import {Icon} from "@/design-system";
import {reservationPreNotice} from "@/shared/reservation-arrival";

/**
 * Preaviso de reserva próxima en la mesa (ej. «En 30 min comenzará la reserva»).
 * Visible tanto en mesas ocupadas como libres para que el mozo prevea antes de
 * que inicie la tolerancia de llegada.
 */
export function ReservationPreNotice({customerName,startsAt,startLabel,nowMs}:{
  customerName:string;
  startsAt:string;
  startLabel:string;
  nowMs:number;
}){
  const notice=reservationPreNotice(startsAt,nowMs);
  const fullText=notice.started
    ?`Comienza la reserva de ${customerName} (${startLabel})`
    :`${notice.label} comenzará la reserva de ${customerName} (${startLabel})`;
  return(
    <span className="salon-table-prenotice" title={fullText}>
      <Icon name="clock" size={14}/>
      <span className="salon-table-prenotice-copy">
        <b>{notice.started?"Comienza la reserva":`${notice.label} comenzará la reserva`}</b>
        <small>{startLabel} · {customerName}</small>
      </span>
    </span>
  );
}
