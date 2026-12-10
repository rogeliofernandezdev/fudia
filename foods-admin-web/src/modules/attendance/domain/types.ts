export type Option={value:string;label:string};
export type Terms={effectiveFrom:string;jobTitle:string;locationId:string;active:boolean;mode:string;rate:number;weekdayRates:Record<string,number>};
export type Employee={id:string;document:string;name:string;contact:string;userId:string;terms:Terms[]};
export type Policy={radiusMeters:number|null;maxAccuracyMeters:number|null;toleranceMinutes:number|null;breakMode:string;fixedBreakMinutes:number|null;extraHourlyRate:number|null;holidayHourlyRate:number|null;monthlyRule:string;absenceRule:string;paymentApproval:boolean|null;worksHolidays:boolean|null};
export type PolicyVersion={locationId:string;effectiveFrom:string;policy:Policy};
export type Mark={kind:string;at:string;latitude?:number;longitude?:number;accuracy?:number};
export type Revision={actor:string;at:string;reason:string;original:Mark[];corrected:Mark[];justified:boolean;paidAbsence:boolean};
export type Journey={id:string;scheduleId?:string;employeeId:string;employeeName:string;locationId:string;locationName:string;date:string;kind:string;activity:string;agreedAmount:number;segments:{start:string;end:string}[];marks:Mark[];revisions:Revision[];justified:boolean;paidAbsence:boolean;justification:string;validated:boolean;cancelled:boolean;holiday:string;unscheduled:boolean;policy:Policy;terms:Terms;calculation:{status:string;shiftStatus:string;plannedMinutes:number;effectiveMinutes:number;breakMinutes:number;lateMinutes:number;beyondTolerance:number;earlyMinutes:number;extraMinutes:number;incidents:string[];nextActions:Option[]}};
export type Estimate={habitual:number;adjustments:number;additional:number;eventual:number;total:number;pending:string[]};
export type Payment={id:string;payableId:string;amount:number;method:string;actor:string;at:string};
export type Balance={id:string;employeeId:string;employeeName:string;kind:string;from:string;to:string;amount:number;requireApproval:boolean|null;needsReview:boolean;paid:number;pending:number;payments:Payment[]};
export type AttendanceLocation={id:string;name:string;timezone:string;country:string};
export type Workspace={observedAt:string;location:AttendanceLocation;employees:Employee[];rows:Journey[];policies:PolicyVersion[];holidays:{date:string;name:string;source:string}[];users:Option[];locations:Option[];catalogs:Record<string,Option[]>;summaries:{employeeId:string;name:string;estimate:Estimate}[];balances:Balance[]};
export type ScheduleEmployeeItem={employee:Employee;jobTitle:string;days:number[];pattern:string;plannedMinutes:number;shiftsCount:number;eventualCount:number;firstWeek:string;startsFrom:string};
export type SchedulePage={observedAt:string;location:AttendanceLocation;items:ScheduleEmployeeItem[];total:number;page:number;pageSize:number;hasEmployees:boolean;activeEmployees:Option[];policies:PolicyVersion[];catalogs:Record<string,Option[]>};
export type ScheduleDraft={id?:string;employeeId:string;locationId:string;from:string;to:string;slots:{weekday:number;start:string;end:string}[];kind:string;activity:string;amount:number};
export function termsAt(employee:Employee,date:string){return [...employee.terms].filter(t=>t.effectiveFrom<=date).sort((a,b)=>b.effectiveFrom.localeCompare(a.effectiveFrom))[0]}
export function effectivePolicy(versions:PolicyVersion[],locationId:string,date:string){const applicable=versions.filter(v=>v.effectiveFrom<=date);const company=applicable.filter(v=>!v.locationId).at(-1)?.policy;const local=applicable.filter(v=>v.locationId===locationId).at(-1)?.policy;const out={...company};for(const[key,value]of Object.entries(local??{})){if(value!==null&&value!=="")Object.assign(out,{[key]:value})}return out as Policy}
export function localDate(value:string|Date,timezone:string){return new Intl.DateTimeFormat("en-CA",{timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(value))}
export function minuteLabel(value:number){return `${Math.floor(value/60)} h ${value%60} min`}
