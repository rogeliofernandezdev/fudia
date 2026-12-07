import {parseReservationDate} from "./reservation-schema";
import type {Reservation} from "./types";
/** El backend autoriza; el reloj evita ofrecer una edición con datos ya vencidos en caché. */
export function canEditReservation(item:Reservation,now=Date.now()){
 return item.canEdit===true&&["pending","confirmed"].includes(item.status)&&parseReservationDate(item.startsAt).getTime()>now;
}
