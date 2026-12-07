import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import {buildSync} from 'esbuild';
const require=createRequire(import.meta.url),compiledModule={exports:{}};
vm.runInNewContext(buildSync({entryPoints:['src/modules/operations/reservations/domain/reservation-clock.ts'],bundle:true,platform:'node',format:'cjs',write:false}).outputFiles[0].text,{module:compiledModule,exports:compiledModule.exports,require,Date});
const {reservationToleranceLabel:label,reservationClockDelay:delay}=compiledModule.exports;
const item={startsAt:'2030-12-07T13:00:00+00',toleranceMinutes:15,status:'confirmed'};
const start=Date.parse('2030-12-07T13:00:00Z');

test('tolerancia: empieza a las 08:00 locales y vence a las 08:15, con offset PostgreSQL',()=>{
 assert.equal(label(item,start-1),'');assert.equal(delay([item],start-10000),10000);
 assert.equal(label(item,start),'Tolerancia: 15:00');assert.equal(delay([item],start),1000);
 assert.equal(label(item,start+7*60000+30000),'Tolerancia: 7:30');
 assert.equal(label(item,start+15*60000),'Tolerancia vencida');assert.equal(delay([item],start+15*60000),null);
 assert.equal(label({...item,toleranceMinutes:0},start),'Tolerancia vencida');
});
test('el reloj se detiene al ubicar, cancelar o finalizar; agrupa todas las reservas',()=>{
 for(const status of ['seated','attended','cancelled','no_show']){
  assert.equal(label({...item,status},start),'');assert.equal(delay([{...item,status}],start),null);
 }
 assert.equal(label({...item,status:'pending'},start),'Tolerancia: 15:00');
 assert.equal(delay([{...item,startsAt:'invalida'}],start),null);
 assert.equal(delay([item,{...item,startsAt:new Date(start+3600000).toISOString()}],start+15*60000),45*60000);
});
