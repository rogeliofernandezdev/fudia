import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {buildSync} from 'esbuild';
import vm from 'node:vm';
const require=createRequire(import.meta.url);
function load(path,context={}){const compiledModule={exports:{}};vm.runInNewContext(buildSync({entryPoints:[path],bundle:true,platform:'node',format:'cjs',write:false,external:['react','zod','react-hook-form']}).outputFiles[0].text,{module:compiledModule,exports:compiledModule.exports,require,Date,Intl,...context});return compiledModule.exports}
const {serverClockTime}=load('src/shared/time/server-clock.ts');
const {reservationToleranceLabel,reservationClockDelay}=load('src/modules/operations/reservations/domain/reservation-clock.ts');
const {reservationResolver}=load('src/modules/operations/reservations/domain/reservation-schema.ts');
const start=Date.parse('2030-12-08T11:25:00Z');
const reservation={startsAt:new Date(start).toISOString(),toleranceMinutes:10,status:'pending'};
test('UTC−5 convierte la cita; la hora del servidor decide cuándo empieza y vence',()=>{
 for(const skew of [-240000,240000]){
  const clock={observedAt:new Date(start-1000).toISOString(),receivedAt:start-1000+skew};
  assert.equal(reservationToleranceLabel(reservation,serverClockTime(clock,clock.receivedAt)),'');
  assert.equal(reservationClockDelay([reservation],serverClockTime(clock,clock.receivedAt)),1000);
  assert.equal(reservationToleranceLabel(reservation,serverClockTime(clock,clock.receivedAt+1000)),'Tolerancia: 10:00');
  assert.equal(reservationToleranceLabel(reservation,serverClockTime(clock,clock.receivedAt+61000)),'Tolerancia: 9:00');
  assert.equal(reservationToleranceLabel(reservation,serverClockTime(clock,clock.receivedAt+601000)),'Tolerancia vencida');
 }
});
test('la validación del formulario usa el mismo reloj al guardar, incluso con desfase',()=>{
 const original=Date.now;const draft={customerName:'Ana',customerPhone:'',date:'2030-12-08',time:'06:25',guests:'2',durationMinutes:'90',toleranceMinutes:'10',depositEnabled:false,depositAmount:'',tableId:'',notes:''};
 try{for(const skew of [-240000,240000]){
  const receivedAt=start-1000+skew,clock={observedAt:new Date(start-1000).toISOString(),receivedAt};Date.now=()=>receivedAt;
  assert.deepEqual({...reservationResolver(draft,{timeZone:'America/Lima',clock}).errors},{});
  Date.now=()=>receivedAt+1000;
  assert.ok(reservationResolver(draft,{timeZone:'America/Lima',clock}).errors.time);
 }}finally{Date.now=original}
});
test('reloj sin metadata conserva compatibilidad y un snapshot inválido no rompe la vista',()=>{
 assert.equal(serverClockTime(undefined,123),123);assert.equal(serverClockTime({observedAt:'invalida',receivedAt:5},123),123);
 assert.equal(serverClockTime({observedAt:new Date(start).toISOString(),receivedAt:100},99),start);
});
test('el hook duerme hasta el inicio según el servidor aunque el navegador ya lo haya pasado',()=>{
 for(const skew of [-240000,240000]){
  let localNow=start-1000+skew,stored=localNow,effect;const timers=[];
  const react={useState:()=>[stored,value=>{stored=value}],useEffect:fn=>{effect=fn}};
  const {useReservationClock:runClock}=load('src/modules/operations/reservations/presentation/use-reservation-clock.ts',{Date:{parse:Date.parse,now:()=>localNow},require:name=>name==='react'?react:require(name),setTimeout:(fn,delay)=>{timers.push({fn,delay});return timers.length},clearTimeout:()=>{},document:{hidden:false,addEventListener:()=>{},removeEventListener:()=>{}}});
  const clock={observedAt:new Date(start-1000).toISOString(),receivedAt:localNow};assert.equal(runClock([reservation],clock),start-1000);effect();timers.shift().fn();assert.equal(timers[0].delay,1000);
  localNow+=1000;timers.shift().fn();assert.equal(runClock([reservation],clock),start);assert.equal(timers[0].delay,1000);
 }
});
