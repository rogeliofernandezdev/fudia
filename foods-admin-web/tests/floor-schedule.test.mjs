import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSync} from 'esbuild';
import vm from 'node:vm';
const code=buildSync({entryPoints:['src/modules/operations/salon/presentation/use-floor-schedule.ts'],bundle:true,external:['react'],platform:'node',format:'cjs',write:false}).outputFiles[0].text;
function harness(data,updatedAt=1000){
 let now=updatedAt,hidden=false,id=0,cleanup;
 const timers=new Map(),listeners=new Set(),calls=[],compiledModule={exports:{}};
 const document={get hidden(){return hidden},addEventListener:(_,fn)=>listeners.add(fn),removeEventListener:(_,fn)=>listeners.delete(fn)};
 const context={module:compiledModule,exports:compiledModule.exports,Date:{now:()=>now,parse:Date.parse},document,setTimeout:(fn,delay)=>{timers.set(++id,{fn,at:now+delay});return id},clearTimeout:id=>timers.delete(id),require:()=>({useEffect:fn=>{cleanup=fn()}})};
 vm.runInNewContext(code,context);
 compiledModule.exports.useFloorSchedule(data,updatedAt,options=>calls.push(options));
 return{calls,timers,advance(ms){now+=ms;for(const [id,timer] of [...timers])if(timer.at<=now){timers.delete(id);timer.fn()}},visibility(value){hidden=value;for(const fn of listeners)fn()},close(){cleanup?.()}};
}
const snapshot={observedAt:'2030-12-08T03:09:00Z',nextChangeAt:'2030-12-08T03:10:00Z'};
test('22:09 → 22:10: una lectura al inicio aunque el reloj del dispositivo difiera',()=>{
 const h=harness(snapshot);assert.equal(h.timers.size,1);h.advance(59999);assert.equal(h.calls.length,0);h.advance(1);assert.equal(h.calls.length,1);assert.equal(h.calls[0].cancelRefetch,false);h.advance(60000);assert.equal(h.calls.length,1);h.close();
});
test('pestaña oculta no consulta; al volver después del inicio relee una vez',()=>{
 const h=harness(snapshot);h.visibility(true);assert.equal(h.timers.size,0);h.advance(120000);assert.equal(h.calls.length,0);h.visibility(false);assert.equal(h.calls.length,1);h.visibility(false);assert.equal(h.calls.length,1);h.close();
});
test('cancelación, cambio de horario o desmontaje retiran el temporizador anterior',()=>{
 const h=harness(snapshot);h.close();assert.equal(h.timers.size,0);h.advance(60000);assert.equal(h.calls.length,0);
 const next=harness({...snapshot,nextChangeAt:'2030-12-08T03:11:00Z'});next.advance(60000);assert.equal(next.calls.length,0);next.advance(60000);assert.equal(next.calls.length,1);next.close();
});
test('sin próximos cambios o con metadata inválida no programa consultas',()=>{
 for(const data of [undefined,{}, {...snapshot,nextChangeAt:undefined},{...snapshot,observedAt:'invalida'}]){const h=harness(data);assert.equal(h.timers.size,0);assert.equal(h.calls.length,0);h.close()}
});
test('una lectura atrasada se actualiza una vez y fechas lejanas no desbordan el timer',()=>{
 const late=harness({...snapshot,nextChangeAt:snapshot.observedAt});assert.equal(late.calls.length,1);late.visibility(false);assert.equal(late.calls.length,1);late.close();
 const distant=harness({...snapshot,nextChangeAt:'2031-12-08T03:09:00Z'});assert.equal([...distant.timers.values()][0].at,1000+2147483647);distant.advance(2147483647);assert.equal(distant.calls.length,0);assert.equal(distant.timers.size,1);distant.close();
});
