import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const read=file=>readFileSync(new URL(`../${file}`,import.meta.url),"utf8");

/** Canal con reloj, ventana y documento simulados. */
function harness(){
  const sources=[];const timers=new Map();let nextTimer=0;let now=1_000_000;
  class FakeEventSource{
    static CONNECTING=0;static OPEN=1;static CLOSED=2;
    constructor(url){this.url=url;this.readyState=0;this.listeners={};this.closed=false;sources.push(this)}
    addEventListener(type,handler){(this.listeners[type]??=[]).push(handler)}
    close(){this.closed=true;this.readyState=2}
    emit(type,data="{}"){for(const handler of this.listeners[type]??[])handler({data})}
  }
  const target=()=>{const handlers={};return{handlers,addEventListener:(type,fn)=>{(handlers[type]??=new Set()).add(fn)},removeEventListener:(type,fn)=>handlers[type]?.delete(fn),fire:type=>{for(const fn of handlers[type]??[])fn()}}};
  const win=target();const doc={...target(),hidden:false};
  const exports={};
  vm.runInNewContext(ts.transpileModule(read("src/shared/live/event-stream.ts"),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText,{
    exports,Object,String,Math,EventSource:FakeEventSource,window:win,document:doc,
    Date:{now:()=>now},
    setTimeout:(fn,ms)=>{const id=++nextTimer;timers.set(id,{fn,ms});return id},
    clearTimeout:id=>timers.delete(id),
  });
  const pending=()=>[...timers.values()];
  const run=ms=>{for(const [id,timer] of [...timers])if(timer.ms===ms){timers.delete(id);timer.fn()}};
  return {stream:exports,sources,timers,pending,run,win,doc,advance:ms=>{now+=ms}};
}

function open(h,extra={}){
  const states=[];const changes=[];
  const close=h.stream.openEventStream("/events",{events:{change:data=>changes.push(data)},onConnected:value=>states.push(value),...extra});
  return {close,states,changes};
}

test("canal: la espera de reintento varía ±25 % y crece hasta 60 s",()=>{
  const h=harness();
  assert.equal(h.stream.jittered(5000,()=>0),3750);
  assert.equal(h.stream.jittered(5000,()=>1),6250);
  const c=open(h);
  for(const expected of [5000,10000,20000,40000,60000,60000]){
    const source=h.sources.at(-1);
    source.readyState=2;source.onerror();
    const retry=h.pending().at(-1);
    assert.ok(retry.ms>=expected*0.75&&retry.ms<=expected*1.25,`${retry.ms} ≈ ${expected}`);
    h.timers.clear();retry.fn();
  }
  h.sources.at(-1).emit("ready");
  h.sources.at(-1).readyState=2;h.sources.at(-1).onerror();
  assert.ok(h.pending().at(-1).ms<=6250,"conectar reinicia la espera");
  c.close();
});

test("canal: sin latido con nombre no hay vigilancia; con latido, el silencio abre otra conexión",()=>{
  const h=harness();
  const c=open(h);
  h.sources[0].emit("ready");
  assert.deepEqual(c.states,[true]);
  assert.equal(h.pending().length,0,"un servidor que solo envía comentarios no arma la vigilancia");
  h.sources[0].emit("ping");
  assert.equal(h.pending()[0].ms,h.stream.STALE_MS);
  h.sources[0].emit("change",'{"topics":["orders"]}');
  assert.deepEqual(c.changes,['{"topics":["orders"]}']);
  assert.equal(h.pending().length,1,"cada evento reinicia la vigilancia sin acumular temporizadores");
  h.run(h.stream.STALE_MS);
  assert.equal(h.sources[0].closed,true,"la conexión muda se cierra");
  assert.equal(h.sources.length,2,"y se abre otra al momento");
  assert.deepEqual(c.states,[true,false]);
  h.sources[1].emit("ready");
  assert.deepEqual(c.states,[true,false,true]);
  // Un error tardío de la conexión anterior no afecta a la nueva.
  h.sources[0].readyState=2;h.sources[0].onerror();
  assert.deepEqual(c.states,[true,false,true]);
  c.close();
});

test("canal: recuperar la red o volver tras una suspensión larga reconecta; una pausa corta no",()=>{
  const h=harness();
  const c=open(h);
  h.sources[0].emit("ready");
  h.win.fire("online");
  assert.equal(h.sources.length,2);assert.equal(h.sources[0].closed,true);
  assert.deepEqual(c.states,[true,false]);
  h.sources[1].emit("ready");
  h.doc.hidden=true;h.doc.fire("visibilitychange");
  h.advance(10_000);h.doc.hidden=false;h.doc.fire("visibilitychange");
  assert.equal(h.sources.length,2,"cambiar de pestaña un momento conserva la conexión");
  h.doc.hidden=true;h.doc.fire("visibilitychange");
  h.advance(h.stream.RESUME_MS+1);h.doc.hidden=false;h.doc.fire("visibilitychange");
  assert.equal(h.sources.length,3,"volver tras más de un minuto abre otra conexión");
  // EventSource reconectando solo (corte o cierre periódico) no duplica conexiones.
  h.sources[2].readyState=0;h.sources[2].onerror();
  assert.equal(h.sources.length,3);
  c.close();
});

test("canal: cerrar no deja conexiones, temporizadores ni escuchas, y no avisa",()=>{
  const h=harness();
  const c=open(h);
  h.sources[0].emit("ready");h.sources[0].emit("ping");
  c.close();
  assert.equal(h.sources[0].closed,true);
  assert.equal(h.pending().length,0);
  assert.equal(h.win.handlers.online.size,0);
  assert.equal(h.doc.handlers.visibilitychange.size,0);
  assert.deepEqual(c.states,[true],"desmontar no dispara relecturas");
  h.win.fire("online");
  assert.equal(h.sources.length,1,"un canal cerrado no revive");
});

test("canal: un evento terminal cierra sin reintento",()=>{
  const h=harness();
  const c=open(h,{terminal:["expired"]});
  h.sources[0].emit("ready");
  h.sources[0].emit("expired");
  assert.equal(h.sources[0].closed,true);
  assert.deepEqual(c.states,[true,false]);
  assert.equal(h.pending().length,0);
  h.win.fire("online");
  assert.equal(h.sources.length,1);
});

test("canal: panel y chat usan el mismo ciclo de vida",()=>{
  assert.match(read("src/shared/live/live-updates.tsx"),/openEventStream\(EVENTS_URL,/);
  assert.match(read("src/modules/concierge-web/presentation/use-chat-events.ts"),/openEventStream\(`\/api\/public\/chat\/\$\{encodeURIComponent\(qr\)\}\/events`,[\s\S]*terminal:\["expired"\]/);
  for(const file of ["src/shared/live/live-updates.tsx","src/modules/concierge-web/presentation/use-chat-events.ts"]){
    assert.doesNotMatch(read(file),/new EventSource/,`${file} no abre conexiones por su cuenta`);
  }
});
