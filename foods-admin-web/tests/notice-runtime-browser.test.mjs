import test from "node:test";
import assert from "node:assert/strict";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {chromium} from "@playwright/test";
import {captureBrowserAudio,noticeCases,noticeRuntimeFixture} from "./helpers/notice-runtime-fixture.mjs";

function audioMetrics(samples,rate){
 let square=0,peak=0;for(const value of samples){square+=value*value;peak=Math.max(peak,Math.abs(value))}
 const power=frequency=>{const coefficient=2*Math.cos(2*Math.PI*frequency/rate);let first=0,second=0;for(const sample of samples){const next=sample+coefficient*first-second;second=first;first=next}return (first*first+second*second-coefficient*first*second)/Math.max(1,samples.length**2)};
 return {rms:Math.sqrt(square/Math.max(1,samples.length)),peak,power};
}
function wav(samples,rate){
 const buffer=Buffer.alloc(44+samples.length*2);buffer.write("RIFF",0);buffer.writeUInt32LE(buffer.length-8,4);buffer.write("WAVEfmt ",8);buffer.writeUInt32LE(16,16);buffer.writeUInt16LE(1,20);buffer.writeUInt16LE(1,22);buffer.writeUInt32LE(rate,24);buffer.writeUInt32LE(rate*2,28);buffer.writeUInt16LE(2,32);buffer.writeUInt16LE(16,34);buffer.write("data",36);buffer.writeUInt32LE(samples.length*2,40);
 samples.forEach((sample,i)=>buffer.writeInt16LE(Math.round(Math.max(-1,Math.min(1,sample))*32767),44+i*2));return buffer;
}
const captureStart=page=>page.evaluate(()=>{window.noticeAudio.chunks=[];window.noticeAudio.recording=true});
const captureEnd=page=>page.evaluate(()=>{window.noticeAudio.recording=false;return {samples:window.noticeAudio.chunks.flat(),rate:window.noticeAudio.rate}});
const deliver=(page,packets)=>page.evaluate(value=>window.noticeFixture.deliver(value),packets);
const countButton=(page,count)=>page.getByRole("button",{name:count?`Avisos: ${count} sin leer`:"Avisos",exact:true});

test("campana: leído estable, reversión segura, todos los tipos y audio real del navegador",{skip:process.env.FUDIA_NOTICE_BROWSER!=="1",timeout:180000},async()=>{
 const fixture=await noticeRuntimeFixture();let browser;
 const artifacts=resolve(".cache/notice-runtime-audio");await mkdir(artifacts,{recursive:true});
 const results=[],behaviorOnly=process.env.FUDIA_NOTICE_SECTION==="behavior";
 try{
  browser=await chromium.launch({headless:true,args:["--autoplay-policy=document-user-activation-required"]});
  const context=await browser.newContext({viewport:{width:1440,height:900}});await context.addInitScript(captureBrowserAudio);
  const page=await context.newPage(),errors=[];page.on("pageerror",error=>errors.push(error.message));
  await page.goto(fixture.origin);await countButton(page,3).waitFor();
  await page.waitForFunction(()=>window.noticeFixture.live&&window.noticeAudio.contexts.length);
  if(!behaviorOnly){
  await page.evaluate(()=>window.noticeFixture.observe());
  await captureStart(page);
  const blocked=fixture.emit("assistance_requested","Atención antes de habilitar audio");await deliver(page,blocked.packets);
  await countButton(page,4).waitFor();await page.waitForTimeout(500);
  const silent=await captureEnd(page);assert.equal(audioMetrics(silent.samples,silent.rate).peak,0,"sin gesto, el navegador no reproduce sonido");
  await page.getByRole("button",{name:"Habilitar audio de prueba",exact:true}).click();
  await page.waitForFunction(()=>window.noticeAudio.contexts.every(context=>context.state==="running"));
  await countButton(page,4).click();
  const post=page.waitForResponse(response=>response.url().endsWith("/notices/"+blocked.id+"/read"));
  await page.getByRole("button",{name:/Atención antes de habilitar audio.*Sin leer/}).click();await post;
  await page.evaluate(()=>window.noticeFixture.refetch());await countButton(page,3).waitFor();
  const values=await page.evaluate(()=>window.noticeFixture.counts);
  const readAt=values.indexOf("Avisos: 3 sin leer",1);assert.ok(readAt>=0);
  assert.ok(values.slice(readAt).every(value=>value==="Avisos: 3 sin leer"),"el refetch en vivo no devuelve el contador a cuatro");
  await deliver(page,fixture.packets());
  await countButton(page,3).click();await page.evaluate(()=>window.noticeFixture.observe());
  const all=page.waitForResponse(response=>new URL(response.url()).pathname==="/api/admin/notices/read");
  await page.getByRole("button",{name:"Marcar como leídos",exact:true}).click();await all;await page.evaluate(()=>window.noticeFixture.refetch());
  await countButton(page,0).waitFor();
  assert.ok((await page.evaluate(()=>window.noticeFixture.counts)).slice(1).every(value=>value==="Avisos"),"leer todos tampoco restaura el contador anterior");
  await countButton(page,0).click();await deliver(page,fixture.packets());
  assert.equal(fixture.requests.filter(r=>r.method==="GET"&&r.path==="/api/admin/notices").length,1,"una lectura inicial; las mutaciones se concilian con el DTO en memoria");

  for(const [kind,title,sound]of noticeCases){
   const close=page.getByRole("button",{name:"Descartar aviso",exact:true});if(await close.isVisible()){await close.click();await page.getByRole("region",{name:"Aviso nuevo",exact:true}).waitFor({state:"hidden"})}
   await captureStart(page);const next=fixture.emit(kind,title,sound==="yape"||sound==="plin"?sound:undefined);await deliver(page,next.packets);
   await countButton(page,next.unread).waitFor();
   if(kind==="pay_detected"){
    await page.getByRole("region",{name:`Pago detectado por ${sound==="yape"?"Yape":"Plin"}`,exact:true}).waitFor();
    assert.equal(await page.getByRole("region",{name:"Aviso nuevo",exact:true}).count(),0,"la campana no duplica el popup del pago");
   }else await page.getByRole("region",{name:"Aviso nuevo",exact:true}).waitFor();
   await page.waitForTimeout(sound==="alert"?2400:sound?1300:500);
   const recording=await captureEnd(page),metrics=audioMetrics(recording.samples,recording.rate);
   if(sound){
    assert.ok(metrics.rms>.001,`${kind}/${sound}: audio PCM real, no solo una llamada simulada`);
    const expected=sound==="yape"?[523.25,659.25,783.99]:sound==="plin"?[1318.51,1975.53]:[783.99,659.25];
    for(const frequency of expected)assert.ok(metrics.power(frequency)>1e-7,`${sound}: frecuencia audible ${frequency} Hz`);
    await writeFile(resolve(artifacts,`${sound}.wav`),wav(recording.samples,recording.rate));
   }else assert.equal(metrics.peak,0,`${kind} permanece silencioso por su política`);
   results.push({kind,sound,rms:metrics.rms,peak:metrics.peak});
   await captureStart(page);await deliver(page,fixture.packets());await page.waitForTimeout(250);
   const duplicate=await captureEnd(page);assert.equal(audioMetrics(duplicate.samples,duplicate.rate).peak,0,"repetir un DTO no repite el sonido");
  }
  console.log("Contador individual/todos estable; matriz completa y audio PCM verificados.");
  await writeFile(resolve(artifacts,"audio-matrix.json"),JSON.stringify({cases:results,blockedUntilGesture:true,counterStable:true},null,2));
  }else{
   await page.getByRole("button",{name:"Habilitar audio de prueba",exact:true}).click();
   await page.waitForFunction(()=>window.noticeAudio.contexts.every(context=>context.state==="running"));
  }

  // A failed write must not replace a newer notice with its old rollback snapshot.
  const failed=fixture.emit("counter_order","Lectura que fallará");await deliver(page,failed.packets);await countButton(page,failed.unread).click();fixture.fail();
  const failure=page.waitForResponse(response=>response.url().endsWith("/notices/"+failed.id+"/read")&&response.status()===503);
  await page.getByRole("button",{name:/Lectura que fallará.*Sin leer/}).click();
  const arriving=fixture.emit("counter_order","Aviso recibido durante la lectura");await deliver(page,arriving.packets);await failure;
  await countButton(page,arriving.unread).waitFor();await countButton(page,arriving.unread).click();
  assert.equal(await page.getByRole("button",{name:/Aviso recibido durante la lectura.*Sin leer/}).count(),1,"el aviso nuevo se conserva al fallar la escritura");
  await countButton(page,arriving.unread).click();

  // Muting the bell suppresses its audio while still presenting the notice.
  await countButton(page,arriving.unread).click();await page.getByRole("button",{name:"Avisos con sonido",exact:true}).click();await countButton(page,arriving.unread).click();
  await captureStart(page);const muted=fixture.emit("assistance_requested","Atención con campana silenciada");await deliver(page,muted.packets);await countButton(page,muted.unread).waitFor();await page.waitForTimeout(1200);
  const mutedRecording=await captureEnd(page);assert.equal(audioMetrics(mutedRecording.samples,mutedRecording.rate).peak,0);
  await countButton(page,muted.unread).click();await page.getByRole("button",{name:"Avisos con sonido",exact:true}).click();await countButton(page,muted.unread).click();

  // Two real pages share Web Locks; the focused page sounds once, including
  // while both application pages are hidden. Closing it transfers leadership.
  const follower=await context.newPage();await follower.goto(fixture.origin);await countButton(follower,muted.unread).waitFor();await follower.getByRole("button",{name:"Habilitar audio de prueba",exact:true}).click();
  await follower.waitForFunction(()=>window.noticeAudio.contexts.every(context=>context.state==="running"));
  // Playwright forces page focus. Model visibility only; Web Audio and Locks remain native.
  const hide=()=>{Object.defineProperty(document,"hidden",{configurable:true,get:()=>true});document.dispatchEvent(new Event("visibilitychange"))};
  await Promise.all([page.evaluate(hide),follower.evaluate(hide)]);
  await Promise.all([captureStart(page),captureStart(follower)]);const background=fixture.emit("assistance_requested","Atención con pestañas ocultas");await Promise.all([deliver(page,background.packets),deliver(follower,background.packets)]);await page.waitForTimeout(1300);
  const [oldAudio,leaderAudio]=await Promise.all([captureEnd(page),captureEnd(follower)]);
  assert.equal(audioMetrics(oldAudio.samples,oldAudio.rate).peak,0,"la pestaña seguidora no duplica el sonido");assert.ok(audioMetrics(leaderAudio.samples,leaderAudio.rate).rms>.001,"el líder oculto conserva la alerta sonora");
  await follower.close();await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event("visibilitychange"))});await page.bringToFront();await page.getByRole("button",{name:"Habilitar audio de prueba",exact:true}).click();
  await captureStart(page);const takeover=fixture.emit("assistance_requested","Atención tras relevo de pestaña");await deliver(page,takeover.packets);await page.waitForTimeout(1300);const after=await captureEnd(page);assert.ok(audioMetrics(after.samples,after.rate).rms>.001);
  assert.equal(errors.length,0);await writeFile(resolve(artifacts,behaviorOnly?"behavior.json":"matrix.json"),JSON.stringify({cases:results,blockedUntilGesture:!behaviorOnly,muted:true,hiddenLeader:true,oneSoundAcrossTabs:true,takeover:true,pageErrors:errors},null,2));
  console.log(JSON.stringify({section:behaviorOnly?"behavior":"all",types:new Set(results.map(c=>c.kind)).size,cases:results.length,audio:"native PCM + frequency checks",rollbackPreservesArrivals:true,hiddenLeader:true,takeover:true,artifacts}));
 }finally{await browser?.close();await fixture.close()}
});
