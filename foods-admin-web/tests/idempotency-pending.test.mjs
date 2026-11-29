import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require=createRequire(import.meta.url),root=new URL("../src/",import.meta.url);
function compile(file,context={},resolve=require){const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(new URL(file,root),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports,require:resolve,...context});return exports;}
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

test("el diario reutiliza la clave de un intento sin confirmar y la libera al confirmar",()=>{
 const storage=fakeSessionStorage();
 const {beginPendingOperation,endPendingOperation}=compile("shared/api/idempotency.ts",{sessionStorage:storage,crypto:{randomUUID:()=>"test-key"}});
 const slot="POST /api/admin/payments";
 // Primer envío: guarda la clave con la huella del cuerpo.
 assert.equal(beginPendingOperation(slot,payload(50),"key-1"),"key-1");
 // Recarga: clave nueva en memoria, mismo cuerpo → reutiliza la clave guardada.
 assert.equal(beginPendingOperation(slot,payload(50),"key-2"),"key-1","un reintento tras recarga no duplica la operación");
 // Mismo intento en memoria con datos editados: conserva su clave; si el anterior
 // quedó confirmado, el backend responde 409 en lugar de aceptar un duplicado.
 assert.equal(beginPendingOperation(slot,payload(70),"key-1"),"key-1");
 // Intento distinto con otros datos: clave nueva y la entrada pasa a ese intento.
 assert.equal(beginPendingOperation(slot,payload(80),"key-3"),"key-3");
 assert.equal(beginPendingOperation(slot,payload(80),"key-4"),"key-3");
 // Éxito: libera la entrada; la operación legítima siguiente usa su propia clave.
 endPendingOperation(slot);
 assert.equal(beginPendingOperation(slot,payload(80),"key-5"),"key-5");
});

test("una entrada vencida no reutiliza la clave de intentos antiguos",()=>{
 const storage=fakeSessionStorage();
 const {beginPendingOperation}=compile("shared/api/idempotency.ts",{sessionStorage:storage,crypto:{randomUUID:()=>"test-key"}});
 const slot="POST /api/admin/expenses";
 beginPendingOperation(slot,payload(20),"key-a");
 const name="foods.pending."+slot;
 const stored=JSON.parse(storage.getItem(name)??"{}");
 storage.setItem(name,JSON.stringify({...stored,at:Date.now()-16*60*1000}));
 assert.equal(beginPendingOperation(slot,payload(20),"key-b"),"key-b");
});

test("sin sessionStorage el diario no interrumpe las escrituras",()=>{
 const {beginPendingOperation,endPendingOperation}=compile("shared/api/idempotency.ts",{crypto:{randomUUID:()=>"test-key"}});
 assert.equal(beginPendingOperation("POST /api/admin/payments",payload(50),"key-1"),"key-1");
 endPendingOperation("POST /api/admin/payments");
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
