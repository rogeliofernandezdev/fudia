import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import vm from 'node:vm';import {buildSync} from 'esbuild';
const require=createRequire(import.meta.url);
function load(path){const compiled=buildSync({entryPoints:[path],bundle:true,platform:'node',format:'cjs',write:false,external:['zod','react-hook-form']}).outputFiles[0].text;const compiledModule={exports:{}};vm.runInNewContext(compiled,{module:compiledModule,exports:compiledModule.exports,require,Date,Intl,Map,Set});return compiledModule.exports}
const time=load('src/modules/operations/reservations/domain/reservation-time.ts');
const rules=load('src/modules/operations/reservations/domain/reservation-rules.ts');
const schema=load('src/modules/operations/reservations/domain/reservation-schema.ts');
const orgSchemas=load('src/modules/organizations/domain/organization-schemas.ts');
test('reservas: el backend y el reloj limitan editar a futuras pendientes o confirmadas',()=>{
 const now=Date.parse('2030-12-07T17:00:00Z');
 for(const status of ['pending','confirmed','seated','attended','cancelled','no_show'])for(const delta of [-1000,0,1000]){
  const item={status,startsAt:new Date(now+delta).toISOString(),canEdit:true};
  assert.equal(rules.canEditReservation(item,now),['pending','confirmed'].includes(status)&&delta>0);
 }
 assert.equal(rules.canEditReservation({status:'pending',startsAt:'2030-12-08T17:00:00Z'},now),false,'sin canEdit del servidor es solo lectura');
 assert.equal(rules.canEditReservation({status:'pending',startsAt:'2030-12-08T17:00:00Z',canEdit:false},now),false);
});
test('reservas: fecha seleccionada y hora se guardan en la zona del local',()=>{
 const start=time.reservationWallTime('2030-12-07','12:30','America/Lima');
 assert.equal(start.toISOString(),'2030-12-07T17:30:00.000Z');
 assert.deepEqual({...time.reservationLocalParts(start,'America/Lima')},{date:'2030-12-07',time:'12:30'});
 assert.equal(time.reservationWallTime('2030-12-07','12:30','Asia/Tokyo').toISOString(),'2030-12-07T03:30:00.000Z');
 assert.ok(Number.isNaN(time.reservationWallTime('2030-02-30','12:30','America/Lima').getTime()));
 assert.ok(Number.isNaN(time.reservationWallTime('2030-03-10','02:30','America/New_York').getTime()),'la hora inexistente por horario de verano se rechaza');
});
test('reservas: el formulario valida la hora del local y conserva los campos elegidos',()=>{
 const draft={customerName:' Ana ',customerPhone:'',date:'2030-12-07',time:'12:30',guests:'2',durationMinutes:'90',toleranceMinutes:'15',depositEnabled:false,depositAmount:'',tableId:'',notes:''};
 const result=schema.reservationResolver(draft,{timeZone:'America/Lima'});
 assert.deepEqual({...result.errors},{});assert.equal(result.values.date,draft.date);assert.equal(result.values.time,draft.time);
});

test('reservas: no acepta días ni horas pasadas, sin margen de cinco minutos',()=>{
 const draft={customerName:'Ana',customerPhone:'',guests:'2',durationMinutes:'90',toleranceMinutes:'15',depositEnabled:false,depositAmount:'',tableId:'',notes:''};
 const originalNow=Date.now;
 try{
  Date.now=()=>Date.parse('2030-12-08T04:59:30Z'); // 7 de diciembre, 23:59:30 en Lima.
  for(const [date,time,field] of [['2030-12-06','23:59','date'],['2030-12-07','23:55','time'],['2030-12-07','23:59','time']]){
   assert.ok(schema.reservationResolver({...draft,date,time},{timeZone:'America/Lima'}).errors[field],`${date} ${time} se rechaza`);
  }
  assert.deepEqual({...schema.reservationResolver({...draft,date:'2030-12-08',time:'00:00'},{timeZone:'America/Lima'}).errors},{});
  Date.now=()=>Date.parse('2030-12-08T05:00:00Z');
  assert.ok(schema.reservationResolver({...draft,date:'2030-12-08',time:'00:00'},{timeZone:'America/Lima'}).errors.time,'rechaza el instante de inicio exacto');
 }finally{Date.now=originalNow}
});

test('garantía en local y reserva admite 0, 0.00 o vacío para no cobrar garantía',()=>{
 const baseLocation={name:'Sede Central',address:'Av. Lima 123',phone:'',openingHours:'',timezone:'America/Lima',fiscalProfileId:'fp-1',reservationPreNoticeMinutes:30,reservationToleranceMinutes:10,reservationDepositEnabled:true};
 for(const amount of ['','0','0.00','20.50']){
  const parsed=orgSchemas.locationSchema.safeParse({...baseLocation,reservationDepositAmount:amount});
  assert.equal(parsed.success,true,`local debe aceptar importe "${amount}"`);
 }
 for(const invalid of ['-5','abc','10.999']){
  const parsed=orgSchemas.locationSchema.safeParse({...baseLocation,reservationDepositAmount:invalid});
  assert.equal(parsed.success,false,`local debe rechazar importe "${invalid}"`);
 }

 const baseReservation={customerName:'Ana',customerPhone:'',date:'2030-12-07',time:'12:30',guests:'2',durationMinutes:'90',toleranceMinutes:'15',depositEnabled:true,tableId:'',notes:''};
 for(const amount of ['','0','0.00','15.00']){
  assert.deepEqual({...schema.reservationResolver({...baseReservation,depositAmount:amount},{timeZone:'America/Lima'}).errors},{},`reserva debe aceptar importe "${amount}"`);
 }
 for(const invalid of ['-1','12.345']){
  assert.ok(schema.reservationResolver({...baseReservation,depositAmount:invalid},{timeZone:'America/Lima'}).errors.depositAmount,`reserva debe rechazar importe "${invalid}"`);
 }
});
