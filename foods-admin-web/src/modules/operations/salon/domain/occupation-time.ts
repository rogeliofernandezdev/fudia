/** El salón se ocupa al guardar la primera comanda activa de esa mesa. */
export type TableOccupationTime={
  label:string;
  description:string;
  needsReview:boolean;
  /** Sin hora de apertura válida no hay tiempo que mostrar en la tarjeta. */
  known:boolean;
};
/** PostgreSQL puede abreviar la zona a «+00»; el navegador solo entiende «+00:00». */
function parseTimestamp(value:string):number{
  return Date.parse(value.replace(/([+-]\d{2})$/,"$1:00"));
}
export function formatTableOccupation(occupiedSince:string|undefined,nowMs:number):TableOccupationTime{
  const openedAt=occupiedSince?parseTimestamp(occupiedSince):NaN;
  if(!Number.isFinite(openedAt)||openedAt>nowMs)return{
    label:"—",description:"No hay una hora de apertura válida",needsReview:false,known:false,
  };
  const minutes=Math.floor((nowMs-openedAt)/60000);
  const hours=Math.floor(minutes/60);
  const remainder=minutes%60;
  const needsReview=hours>=24;
  // Igual que el dashboard: las horas totales conservan los minutos también tras un día.
  const label=hours>0?`${hours} h ${remainder} min`:`${minutes} min`;
  return{
    label,
    description:needsReview?`Ocupada desde hace ${label}. Revisar una posible comanda antigua abierta.`:`Mesa ocupada desde hace ${label}.`,
    needsReview,
    known:true,
  };
}
