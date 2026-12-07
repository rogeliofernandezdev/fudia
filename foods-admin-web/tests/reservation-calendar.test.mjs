import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
const require=createRequire(import.meta.url);
const exports={};
vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/modules/operations/reservations/domain/reservation-calendar.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports,require:name=>name==='./reservation-schema'?{parseReservationDate:value=>new Date(value.replace(/([+-]\d{2})$/,'$1:00'))}:require(name)});
const calendar=exports;
test('calendario: semana empieza en lunes, meses completos y cambio de año',()=>{
 const week=calendar.reservationCalendarRange('week','2026-12-06');
 assert.equal(week.from,'2026-11-30');assert.equal(week.to,'2026-12-07');assert.equal(week.days.length,7);
 const month=calendar.reservationCalendarRange('month','2026-12-31');
 assert.equal(month.from,'2026-11-30');assert.equal(month.to,'2027-01-11');assert.equal(month.days.length,42);
 assert.equal(calendar.moveReservationCalendar('month','2026-12-31',1),'2027-01-01');
 assert.equal(calendar.moveReservationCalendar('week','2026-12-31',1),'2027-01-07');
});
test('calendario: agrupa por la zona del local y conserva reservas que cruzan medianoche',()=>{
 const notice=(id,startsAt,durationMinutes)=>({id,startsAt,durationMinutes,customerName:id});
 const days=['2030-12-06','2030-12-07','2030-12-08'];
 const items=[notice('cruza','2030-12-07T04:30:00+00',90),notice('borde','2030-12-07T03:30:00Z',90),notice('tarde','2030-12-08T04:30:00Z',90)];
 const groups=calendar.reservationsByCalendarDay(items,days,'America/Lima');
 assert.deepEqual([...groups.get(days[0])].map(item=>item.id),['borde','cruza']);
 assert.deepEqual([...groups.get(days[1])].map(item=>item.id),['cruza','tarde']);
 assert.deepEqual([...groups.get(days[2])].map(item=>item.id),['tarde']);
 assert.equal(calendar.reservationCalendarHour(items[0],days[1],'America/Lima'),0);
 assert.equal(calendar.reservationCalendarDay('2030-12-07T01:00:00Z','America/Lima'),'2030-12-06');
 assert.equal(calendar.reservationCalendarDay('2030-12-07T01:00:00Z','Asia/Tokyo'),'2030-12-07');
});
test('calendario: agrupa todas las reservas del período, por encima de una página',()=>{
 const items=Array.from({length:150},(_,i)=>({id:String(i),customerName:'Cliente '+i,startsAt:'2030-12-07T17:00:00Z',durationMinutes:90}));
 assert.equal(calendar.reservationsByCalendarDay(items,['2030-12-07'],'America/Lima').get('2030-12-07').length,150);
});
