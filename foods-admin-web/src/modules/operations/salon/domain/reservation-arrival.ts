/**
 * Tolerancia de llegada de una reserva en el salón. La reserva aparece en el
 * plano desde su hora y la espera corre hacia cero; al vencer, el API deja de
 * enviarla (la mesa queda libre) y el barrido la marca «No asistió».
 */
export type ReservationArrival={
  /** Milisegundos que faltan; 0 cuando la espera venció o no es válida. */
  remainingMs:number;
  /** Fracción restante de la tolerancia (1 → recién empieza, 0 → vencida). */
  fraction:number;
  /** Cuenta regresiva «m:ss» o «h:mm:ss». */
  label:string;
  /** Últimos 3 minutos: el anillo y el contador pasan a advertencia. */
  warning:boolean;
  expired:boolean;
  /** Fin de la espera; NaN sin hora válida. */
  deadlineMs:number;
};

export const RESERVATION_WARNING_MS=3*60_000;

const pad=(value:number)=>String(value).padStart(2,"0");

export function reservationArrival(startsAt:string,toleranceMinutes:number,nowMs:number):ReservationArrival{
  const startMs=Date.parse(startsAt);
  const toleranceMs=Math.max(0,Math.floor(Number(toleranceMinutes)||0))*60_000;
  const deadlineMs=Number.isFinite(startMs)?startMs+toleranceMs:Number.NaN;
  const remainingMs=Number.isFinite(deadlineMs)?Math.max(0,Math.min(toleranceMs,deadlineMs-nowMs)):0;
  const seconds=Math.ceil(remainingMs/1000);
  const hours=Math.floor(seconds/3600);
  const minutes=Math.floor((seconds%3600)/60);
  const rest=seconds%60;
  return{
    remainingMs,
    fraction:toleranceMs>0?remainingMs/toleranceMs:0,
    label:hours>0?`${hours}:${pad(minutes)}:${pad(rest)}`:`${minutes}:${pad(rest)}`,
    warning:remainingMs>0&&remainingMs<=RESERVATION_WARNING_MS,
    expired:remainingMs<=0,
    deadlineMs,
  };
}
