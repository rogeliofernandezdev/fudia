const formats=new Map<string,Intl.DateTimeFormat>();
/** Campos del reloj del local, independientes de la zona del dispositivo. */
export function reservationLocalParts(value:Date,timeZone?:string){
 if(Number.isNaN(value.getTime()))return {date:"",time:""};
 let format=formats.get(timeZone||"");
 if(!format){format=new Intl.DateTimeFormat("en-CA",{timeZone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});formats.set(timeZone||"",format)}
 const parts=Object.fromEntries(format.formatToParts(value).map(part=>[part.type,part.value]));
 return {date:`${parts.year}-${parts.month}-${parts.day}`,time:`${parts.hour}:${parts.minute}`};
}
export function reservationWallTime(date:string,time:string,timeZone?:string){
 if(!timeZone)return new Date(`${date}T${time}`);
 const wanted=new Date(`${date}T${time}:00Z`).getTime();
 if(!Number.isFinite(wanted))return new Date(NaN);
 let instant=wanted;
 for(let i=0;i<3;i++){
  const parts=reservationLocalParts(new Date(instant),timeZone);
  const rendered=new Date(`${parts.date}T${parts.time}:00Z`).getTime();
  instant+=wanted-rendered;
 }
 const result=new Date(instant),parts=reservationLocalParts(result,timeZone);
 return parts.date===date&&parts.time===time?result:new Date(NaN);
}
