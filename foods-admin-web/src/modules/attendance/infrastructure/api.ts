import {apiFetch} from "@/shared/api/client";
import {idempotencyHeader} from "@/shared/api/idempotency";
import type {Employee,PolicyVersion,ScheduleDraft,SchedulePage,Workspace,Mark,Balance} from "../domain/types";
export function getAttendance(from:string,to:string,options?:{view?:"full"|"marks"|"calendar";employeeId?:string}){
  const params=new URLSearchParams({from,to});
  if(options?.view)params.set("view",options.view);
  if(options?.employeeId)params.set("employeeId",options.employeeId);
  return apiFetch<Workspace>("attendance?"+params);
}
export function getAttendanceSchedules(params:{q?:string;page:number;pageSize:number;from:string;to:string}){
  const search=new URLSearchParams({page:String(params.page),pageSize:String(params.pageSize),from:params.from,to:params.to});
  if(params.q?.trim())search.set("q",params.q.trim());
  return apiFetch<SchedulePage>("attendance/schedules?"+search);
}
function write<T=void>(path:string,body:unknown,key:string,method="POST"){return apiFetch<T>(path,{method,headers:idempotencyHeader(key),body:JSON.stringify(body)})}
export function saveEmployee(employee:Employee,key:string){return write("attendance/employees"+(employee.id?"/"+employee.id:""),employee,key,employee.id?"PATCH":"POST")}
export function savePolicy(policy:PolicyVersion,key:string){return write("attendance/policies",policy,key)}
export function saveSchedule(schedule:ScheduleDraft,key:string){return write("attendance/schedules",schedule,key)}
export function reviewJourney(id:string,input:{action:string;reason:string;marks?:Mark[];justified?:boolean;paidAbsence?:boolean},key:string){return write("attendance/journeys/"+id+"/review",input,key)}
export function settleAttendance(employeeId:string,from:string,to:string,key:string){return write("attendance/settlements",{employeeId,from,to},key)}
export function importHolidays(input:{year:number;source:string;items:{date:string;name:string}[]},key:string){return write("attendance/holidays",input,key)}
export function getHolidays(year:number){return apiFetch<{items:{date:string;name:string;source:string}[]}>("attendance/holidays?"+new URLSearchParams({year:String(year)}))}
export async function markAttendance(id:string,kind:string,key:string){if(!navigator.geolocation)throw new Error("Este dispositivo no permite obtener ubicación.");const position=await new Promise<GeolocationPosition>((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,error=>reject(new Error(error.code===1?"Permite el acceso a tu ubicación para marcar.":"No pudimos obtener una ubicación precisa. Intenta nuevamente.")),{enableHighAccuracy:true,timeout:20000,maximumAge:0}));const{latitude,longitude,accuracy}=position.coords;return write(id?"attendance/journeys/"+id+"/marks":"attendance/holiday-marks",{kind,latitude,longitude,accuracy},key)}
export type PersonnelRequest={id:string;payableId:string;employeeName:string;amount:number;method:string;status:string;requestedBy:string;decidedBy:string;reason:string;at:string};
export function getPersonnel(){return apiFetch<{items:Balance[];requests:PersonnelRequest[]}>("personnel-payments")}
export function payPersonnel(shift:string,input:{payableId:string;amount:number;paymentMethod:string;requestId:string;action:string},key:string){return write("cash-shifts/"+shift+"/personnel-payments",input,key)}
export function decidePersonnel(id:string,decision:string,reason:string,key:string){return write("personnel-payment-requests/"+id+"/decision",{decision,reason},key)}
