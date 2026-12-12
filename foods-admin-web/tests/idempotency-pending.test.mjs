import {liveResponseStub} from "./helpers/live-response-stub.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require=createRequire(import.meta.url),root=new URL("../src/",import.meta.url);
function compile(file,context={},resolve=require){const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(new URL(file,root),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports,process:{env:{}},require:name=>name.endsWith("live-responses")?liveResponseStub:resolve(name),...context});return exports;}
function fakeSessionStorage(){
 const map=new Map();
 return{
  getItem:key=>map.has(key)?map.get(key):null,
  setItem:(key,value)=>{map.set(key,String(value))},
  removeItem:key=>{map.delete(key)},
  clear:()=>map.clear(),
 };
}
const payload=amount=>JSON.stringify({orderId:"order",method:"card",amount});

const journalOf=storage=>JSON.parse(storage.getItem("foods.pendingOperations")??"{}");

test("el diario reutiliza la clave de un intento incierto y la libera al confirmar",()=>{
 const storage=fakeSessionStorage();
 const {beginPendingOperation,endPendingOperation}=compile("shared/api/idempotency.ts",{sessionStorage:storage,crypto:{randomUUID:()=>"test-key"}});
 const scope="POST /api/admin/payments";
 // Primer envío: guarda la clave con la huella del cuerpo.
 assert.equal(beginPendingOperation(scope,payload(50),"key-1"),"key-1");
 // Recarga: clave nueva en memoria, mismo cuerpo → reutiliza la clave guardada.
 assert.equal(beginPendingOperation(scope,payload(50),"key-2"),"key-1","un reintento tras recarga no duplica la operación");
 // Mismo intento en memoria con datos editados: conserva su clave; si el anterior
 // quedó confirmado, el backend responde 409 en lugar de aceptar un duplicado.
 assert.equal(beginPendingOperation(scope,payload(70),"key-1"),"key-1");
 // Intento distinto con otros datos: clave propia.
 assert.equal(beginPendingOperation(scope,payload(80),"key-3"),"key-3");
 assert.equal(beginPendingOperation(scope,payload(80),"key-4"),"key-3");
 // Éxito: libera la entrada; la operación legítima siguiente usa su propia clave.
 endPendingOperation(scope,"key-3");
 assert.equal(beginPendingOperation(scope,payload(80),"key-5"),"key-5");
});

test("intentos independientes de otro pedido u otra cuenta no reemplazan uno pendiente",()=>{
 const storage=fakeSessionStorage();
 const {beginPendingOperation}=compile("shared/api/idempotency.ts",{sessionStorage:storage,crypto:{randomUUID:()=>"test-key"}});
 const send=id=>`POST /api/admin/orders/${id}/send`;
 assert.equal(beginPendingOperation(send("order-a"),"","key-a"),"key-a");
 assert.equal(beginPendingOperation(send("order-b"),"","key-b"),"key-b");
 // Tras recargar, cada pedido recupera su propia clave pendiente.
 assert.equal(beginPendingOperation(send("order-a"),"","fresh-a"),"key-a");
 assert.equal(beginPendingOperation(send("order-b"),"","fresh-b"),"key-b");
 // La misma ruta con cuerpos de cuentas distintas tampoco se pisa.
 const pay=order=>JSON.stringify({orderId:order,method:"card",amount:20});
 assert.equal(beginPendingOperation("POST /api/admin/payments",pay("one"),"pay-1"),"pay-1");
 assert.equal(beginPendingOperation("POST /api/admin/payments",pay("two"),"pay-2"),"pay-2");
 assert.equal(beginPendingOperation("POST /api/admin/payments",pay("one"),"fresh"),"pay-1");
 assert.equal(beginPendingOperation("POST /api/admin/payments",pay("two"),"fresh"),"pay-2");
 assert.equal(Object.keys(journalOf(storage)).length,4);
});

test("solo un resultado incierto conserva la clave; una respuesta definitiva la libera",()=>{
 const storage=fakeSessionStorage();
 const {beginPendingOperation,settlePendingOperation,isUncertainOutcome}=compile("shared/api/idempotency.ts",{sessionStorage:storage,crypto:{randomUUID:()=>"test-key"}});
 const scope="POST /api/admin/expenses/e1/void";
 const body=JSON.stringify({reason:"Duplicado"});
 for(const status of [500,502,503,504,408]){
  assert.equal(isUncertainOutcome(status),true,`${status} es incierto`);
  beginPendingOperation(scope,body,"kept");
  settlePendingOperation(scope,"kept",status);
  assert.equal(beginPendingOperation(scope,body,"other"),"kept",`${status} conserva la clave`);
 }
 for(const status of [200,201,204,400,403,404,409,422]){
  assert.equal(isUncertainOutcome(status),false,`${status} es definitivo`);
  const key=beginPendingOperation(scope,body,`definitive-${status}`);
  settlePendingOperation(scope,key,status);
  assert.equal(beginPendingOperation(scope,body,`next-${status}`),`next-${status}`,`${status} libera la clave`);
  settlePendingOperation(scope,`next-${status}`,200);
 }
});

test("una entrada vencida no reutiliza la clave de intentos antiguos",()=>{
 const storage=fakeSessionStorage();
 const {beginPendingOperation}=compile("shared/api/idempotency.ts",{sessionStorage:storage,crypto:{randomUUID:()=>"test-key"}});
 const scope="POST /api/admin/expenses";
 beginPendingOperation(scope,payload(20),"key-a");
 const journal=journalOf(storage);
 for(const id of Object.keys(journal))journal[id].at=Date.now()-16*60*1000;
 storage.setItem("foods.pendingOperations",JSON.stringify(journal));
 assert.equal(beginPendingOperation(scope,payload(20),"key-b"),"key-b");
 // La entrada vencida se poda al escribir.
 assert.deepEqual(Object.values(journalOf(storage)).map(entry=>entry.key),["key-b"]);
});

test("sin sessionStorage el diario no interrumpe las escrituras",()=>{
 const {beginPendingOperation,endPendingOperation,settlePendingOperation}=compile("shared/api/idempotency.ts",{crypto:{randomUUID:()=>"test-key"}});
 assert.equal(beginPendingOperation("POST /api/admin/payments",payload(50),"key-1"),"key-1");
 endPendingOperation("POST /api/admin/payments","key-1");
 settlePendingOperation("POST /api/admin/payments","key-1",503);
});

test("authenticatedFetch libera la clave ante un 4xx definitivo y la conserva ante un 5xx",async()=>{
 const storage=fakeSessionStorage();
 const sent=[];
 const statuses=[409,503,200];
 const fetch=async(url,init)=>{
  sent.push({headers:init.headers});
  const status=statuses.shift();
  return{ok:status<300,status,text:async()=>JSON.stringify(status<300?{ok:true}:{code:"conflict",message:"No"})};
 };
 const {authenticatedFetch}=compile("shared/api/client.ts",{sessionStorage:storage,fetch},name=>
  name==="@/shared/session/expire-session"?{expireBrowserSession(){}}:
  name==="@/shared/api/idempotency"?compile("shared/api/idempotency.ts",{sessionStorage:storage,crypto:{randomUUID:()=>"test-key"}}):
  require(name));
 const close=key=>authenticatedFetch("/api/admin/orders/o1/bill/close",{method:"POST",headers:{"Idempotency-Key":key}});
 await assert.rejects(close("click-1"));
 // 409 es definitivo: el siguiente intento usa la clave del componente.
 await assert.rejects(close("click-2"));
 assert.equal(sent[1].headers["Idempotency-Key"],"click-2");
 // 503 es incierto: tras recargar se reutiliza la clave enviada.
 await close("click-3");
 assert.equal(sent[2].headers["Idempotency-Key"],"click-2","un 5xx conserva la clave del intento");
});

test("las escrituras críticas envían Idempotency-Key desde el intento que las inicia",()=>{
 const source=file=>readFileSync(new URL(file,root),"utf8");
 const sends=(file,...functions)=>{
  const text=source(file);
  for(const name of functions){
   const start=text.search(new RegExp(`(function|const) ${name}\\b`));
   assert.notEqual(start,-1,`${name} existe en ${file}`);
   const next=text.indexOf("\nexport ",start+1);
   const body=text.slice(start,next===-1?undefined:next);
   assert.match(body,/idempotencyHeader\(|"Idempotency-Key":/,`${name} envía la cabecera`);
  }
 };
 sends("modules/operations/orders/infrastructure/orders-api.ts","sendOrder","updateOrderStatus");
 sends("modules/operations/orders/infrastructure/service-api.ts","closeOrderAccount");
 sends("modules/operations/salon/infrastructure/salon-api.ts","sendSalonOrder","updateSalonOrderStatus","updateSalonOrder");
 sends("modules/operations/reservations/infrastructure/reservations-api.ts","saveReservation","chargeReservationDeposit","refundReservationDeposit");
 sends("modules/operations/tips/infrastructure/tips-api.ts","createTipPayout");
 sends("modules/expenses/infrastructure/expenses-api.ts","voidExpense");
 sends("modules/supply/purchases/infrastructure/purchases-api.ts","approvePurchaseOrder");
 sends("modules/einvoicing/infrastructure/einvoicing-api.ts","retryFiscalDocument");
 // La clave nace con el intento del registro y rota al confirmarlo.
 for(const [file,intent] of [
  ["modules/operations/orders/presentation/orders-manager.tsx","send:"],
  ["modules/operations/orders/presentation/order-service-controls.tsx","bill-close:"],
  ["modules/operations/salon/presentation/salon-manager.tsx","status:"],
  ["modules/operations/reservations/presentation/reservations-page.tsx","deposit-refund:"],
  ["modules/expenses/presentation/expenses-page.tsx","void:"],
  ["modules/supply/purchases/presentation/purchases-page.tsx","approve:"],
  ["modules/einvoicing/presentation/fiscal-documents-page.tsx","retry:"],
 ]){
  const text=source(file);
  assert.ok(text.includes(`intents.keyFor(\`${intent}`),`${file} usa la clave del intento ${intent}`);
  assert.ok(text.includes(`intents.settle(\`${intent}`)||text.includes("intents.settle(v.status"),`${file} rota la clave al confirmar`);
 }
});

test("authenticatedFetch conserva la clave ante resultado incierto y la libera al confirmar",async()=>{
 const storage=fakeSessionStorage();
 const sent=[];
 let dropResponse=true;
 const fetch=async(url,init)=>{
  sent.push({url,method:init.method,headers:init.headers,body:init.body});
  if(dropResponse){dropResponse=false;throw new TypeError("network dropped");}
  return{ok:true,status:200,text:async()=>JSON.stringify({ok:true})};
 };
 const {authenticatedFetch}=compile("shared/api/client.ts",{sessionStorage:storage,fetch},name=>
  name==="@/shared/session/expire-session"?{expireBrowserSession(){}}:
  name==="@/shared/api/idempotency"?compile("shared/api/idempotency.ts",{sessionStorage:storage,crypto:{randomUUID:()=>"test-key"}}):
  require(name));
 const request=(key,amount)=>authenticatedFetch("/api/admin/payments",{method:"POST",headers:{"Idempotency-Key":key},body:payload(amount)});
 // Primer intento: la respuesta nunca llega; el diario conserva la clave.
 await assert.rejects(request("dialog-1",50),/network dropped/);
 assert.equal(sent[0].headers["Idempotency-Key"],"dialog-1");
 // «Recarga»: el diálogo ya no recuerda su clave; el cliente HTTP reutiliza la
 // guardada para el mismo cuerpo, de modo que el API recupera lo confirmado.
 await request("dialog-2",50);
 assert.equal(sent[1].headers["Idempotency-Key"],"dialog-1","la clave del intento pendiente sobrevive a la recarga");
 // El éxito liberó el diario: un envío posterior usa su propia clave.
 await request("dialog-3",50);
 assert.equal(sent[2].headers["Idempotency-Key"],"dialog-3");
 // Un cuerpo distinto nunca hereda la clave de otro intento.
 await request("dialog-4",70);
 assert.equal(sent[3].headers["Idempotency-Key"],"dialog-4");
 // Lecturas y escrituras sin clave no tocan el diario.
 await authenticatedFetch("/api/admin/orders?q=1");
 assert.equal(sent.at(-1).method??"GET","GET");
 assert.equal("Idempotency-Key" in sent.at(-1).headers,false);
});

test("platformFetch aplica el mismo diario a los cobros SaaS",async()=>{
 const storage=fakeSessionStorage();
 const sent=[];
 let dropResponse=true;
 const fetch=async(url,init)=>{
  sent.push({url,method:init.method,headers:init.headers});
  if(dropResponse){dropResponse=false;throw new TypeError("network dropped");}
  return{status:200,ok:true,headers:{get:()=>null},text:async()=>"{}"};
 };
 const {recordSubscriptionPayment}=compile("modules/platform/infrastructure/platform-api.ts",{sessionStorage:storage,fetch},name=>
  name==="@/shared/api/client"?{ApiClientError:class extends Error{},apiFetch:async()=>({})}:
  name==="@/shared/session/expire-session"?{expireBrowserSession(){}}:
  name==="@/shared/api/idempotency"?compile("shared/api/idempotency.ts",{sessionStorage:storage,crypto:{randomUUID:()=>"test-key"}}):
  name==="../domain/concierge-usage"?{}:
  require(name));
 const payment={amount:"50",currency:"PEN",status:"paid",provider:"manual",externalReference:"",paidAt:""};
 await assert.rejects(recordSubscriptionPayment(payment,undefined,"dialog-1"),/network dropped/);
 assert.equal(sent[0].headers["Idempotency-Key"],"dialog-1");
 // Tras «recargar», el mismo cobro reutiliza la clave pendiente en lugar de duplicarse.
 await recordSubscriptionPayment(payment,undefined,"dialog-2");
 assert.equal(sent[1].headers["Idempotency-Key"],"dialog-1");
 await recordSubscriptionPayment(payment,undefined,"dialog-3");
 assert.equal(sent[2].headers["Idempotency-Key"],"dialog-3","el éxito libera el diario");
});

for(const client of ["admin","platform"])for(const cut of ["stream","json","empty"]){
 test(`${client}: respuesta 200 cortada (${cut}) recupera el mismo cobro tras recargar`,async()=>{
  const storage=fakeSessionStorage(),sent=[];
  const committed=new Map();let broken=true,effects=0;
  const fetch=async(url,init)=>{
   const key=init.headers["Idempotency-Key"];sent.push(key);
   if(!committed.has(key)){effects++;committed.set(key,{id:"payment",amount:"50"})}
   const text=async()=>{
    if(broken){broken=false;if(cut==="stream")throw new TypeError("response interrupted");return cut==="empty"?"":'{"id":"payment"'}
    return JSON.stringify(committed.get(key));
   };
   return{status:200,ok:true,headers:new Headers(),text};
  };
  const resolve=name=>name==="@/shared/session/expire-session"?{expireBrowserSession(){}}:
   name==="@/shared/api/idempotency"?compile("shared/api/idempotency.ts",{sessionStorage:storage}):
   name==="@/shared/api/client"?{ApiClientError:class extends Error{},apiFetch:async()=>({})}:
   name==="../domain/concierge-usage"?{}:require(name);
  const payment={amount:"50",currency:"PEN",status:"paid",provider:"manual",externalReference:"",paidAt:""};
  // New module instance simulates losing all component/module memory on reload.
  const request=key=>client==="admin"
   ?compile("shared/api/client.ts",{fetch},resolve).authenticatedFetch("/api/admin/payments",{method:"POST",headers:{"Idempotency-Key":key},body:payload(50)})
   :compile("modules/platform/infrastructure/platform-api.ts",{fetch},resolve).recordSubscriptionPayment(payment,undefined,key);
  await assert.rejects(request("original-attempt"));
  assert.equal(Object.keys(journalOf(storage)).length,1,"el cuerpo no confirmado conserva el intento");
  assert.equal((await request("key-after-reload")).id,"payment");
  assert.deepEqual(sent,["original-attempt","original-attempt"]);
  assert.equal(effects,1,"no crea un segundo pago al recuperar la respuesta");
  assert.equal(Object.keys(journalOf(storage)).length,0);
 });
}
