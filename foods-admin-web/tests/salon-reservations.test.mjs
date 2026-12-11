import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import ts from "typescript";
import {liveResponseStub} from "./helpers/live-response-stub.mjs";
const require=createRequire(import.meta.url);
const source=readFileSync(new URL("../src/modules/operations/salon/presentation/salon-manager.tsx",import.meta.url),"utf8");
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
function loadShared(path){
 const exports={};
 const source=readFileSync(new URL(`../src/shared/${path}.ts`,import.meta.url),"utf8");
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports,Date,Intl});
 return exports;
}
const regional=loadShared("i18n/regional-format");
const arrival=loadShared("reservation-arrival");
const tableStatus={};
vm.runInNewContext(ts.transpileModule(readFileSync(new URL("../src/modules/operations/salon/domain/table-status.ts",import.meta.url),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:tableStatus});
function render(tables){
 const exports={},changes=[];
 vm.runInNewContext(code,{exports,Date,Intl,require:name=>{
  if(name.endsWith(".css"))return{};
  if(name==="@/shared/live/live-responses")return liveResponseStub;
  if(name==="@/shared/api/idempotency")return{newOperationKey:()=>"test-operation-key",idempotencyHeader:key=>({"Idempotency-Key":key})};
  if(name==="react")return{useState:initial=>[typeof initial==="function"?initial():initial,value=>changes.push(value)],useEffect:()=>{},useCallback:fn=>fn};
  if(name==="react/jsx-runtime")return require(name);
  if(name==="@tanstack/react-query")return{useQueryClient:()=>({invalidateQueries:()=>Promise.resolve()}),useQuery:options=>options.queryKey[0]==="salon-floor"?{data:{items:tables},isLoading:false,isError:false}:{},useMutation:()=>({})};
  if(name==="@/providers/session-context")return{useSession:()=>({can:()=>true,user:{id:"waiter"},location:{country:"PE",timezone:"America/Lima"}})};
  if(name==="@/providers/feedback-provider")return{useFeedback:()=>({notify:()=>{}})};
  if(name==="@/providers")return{useMoney:()=>value=>String(value)};
  if(name.endsWith("/use-floor-schedule"))return{useFloorSchedule:()=>{}};
  if(name.endsWith("/use-reservation-clock"))return{useReservationClock:()=>Date.now()};
  if(name.endsWith("/occupation-time"))return{formatTableOccupation:()=>null};
  if(name.endsWith("/table-status"))return tableStatus;
  if(name.endsWith("/regional-format"))return{formatRegionalDateTime:(value,context,options)=>regional.formatRegionalDateTime(value,context,{...options,hourCycle:"h23"})};
  if(name==="@/shared/reservation-arrival")return arrival;
  if(name==="@/shared/time/server-clock")return loadShared("time/server-clock");
  if(name.endsWith("/use-order-deep-link"))return{useOrderDeepLink:()=>{}};
  if(name==="@/shared/hooks/use-intent-keys")return{useIntentKeys:()=>({keyFor:()=>"test-intent-key",settle:()=>{}})};
  if(name.endsWith("/order-meta"))return{statusMeta:{nuevo:{label:"Sin enviar",tone:"gray"}}};
  return new Proxy({},{get:(_,key)=>String(key)});
 }});
 return{tree:exports.SalonManager(),changes};
}
function nodes(root){return[root,...(Array.isArray(root)?root:root?.props?.children?Array.isArray(root.props.children)?root.props.children:[root.props.children]:[]).flatMap(child=>typeof child==="object"&&child?nodes(child):[child])].filter(Boolean)}
const table=(id,reservation,order=null,upcomingReservation=undefined)=>({id,name:id,zone:"Salón",seats:4,reservation,upcomingReservation,order});
const reservation={id:"reservation",customerName:"Rosa Quispe",startsAt:"2026-11-28T18:00:00Z",endsAt:"2026-11-28T19:30:00Z",toleranceMinutes:15,status:"confirmed"};

test("la mesa reservada identifica al cliente, bloquea la apertura y no cuenta como libre",()=>{
 const {tree,changes}=render([table("01",reservation),table("02")]);
 const all=nodes(tree),card=all.find(node=>node?.props?.className==="salon-table occupied awaiting has-guest");
 assert.ok(card);assert.equal(card.props.disabled,true);assert.match(card.props["aria-label"],/reserva de Rosa Quispe, reservada, espera hasta las 13:15/);
 const content=nodes(card);assert.ok(content.includes("Reserva 13:00"),"la cabecera dice la hora de la reserva");assert.ok(content.includes("Reservada"));assert.ok(content.includes("Esperando al cliente"));
 const wait=content.find(node=>node?.props?.startsAt===reservation.startsAt);assert.equal(wait.props.toleranceMinutes,15,"el anillo cuenta la tolerancia configurada");assert.equal(wait.props.customerName,"Rosa Quispe","el nombre va bajo la mesa");
 card.props.onClick();assert.equal(changes.length,0,"una tarjeta obsoleta tampoco abre una comanda reservada");
 const free=all.find(node=>node?.props?.className==="free");assert.ok(nodes(free).some(node=>node?.type==="b"&&node.props.children===1));
});
test("ubicar al cliente habilita su comanda y precarga el nombre de la reserva",()=>{
 const {tree,changes}=render([table("01",{...reservation,status:"seated"})]);
 const card=nodes(tree).find(node=>node?.props?.className==="salon-table occupied has-guest");
 assert.ok(nodes(card).includes("Salón"),"ya sentada, la cabecera muestra la zona");
 assert.ok(nodes(card).some(node=>node?.props?.className==="salon-table-guest"&&nodes(node).includes("Rosa Quispe")),"quien reservó sigue bajo el plato");
 const occupied=nodes(tree).find(node=>node?.props?.className==="occupied");assert.ok(nodes(occupied).some(node=>node?.type==="b"&&node.props.children===1));
 assert.equal(card.props.disabled,false);assert.ok(nodes(card).includes("En mesa"));
 assert.ok(nodes(card).some(node=>node?.props?.className==="salon-table-reserved"),"ya en mesa, el plato conserva el calendario");card.props.onClick();
 const draft=changes.find(value=>value?.tableId==="01");assert.equal(draft.customerName,"Rosa Quispe");
});
test("una mesa atendida vuelve libre y la reserva no oculta el detalle de una cuenta abierta",()=>{
 const free=render([table("01")]);const freeCard=nodes(free.tree).find(node=>node?.props?.className==="salon-table free");
 assert.equal(freeCard.props.disabled,false);assert.ok(nodes(freeCard).includes("Libre"));freeCard.props.onClick();assert.ok(free.changes.some(value=>value?.tableId==="01"));
 const active=render([table("02",reservation,{id:"order",code:"PED-1",status:"nuevo",total:"10"})]);
 const card=nodes(active.tree).find(node=>node?.props?.className==="salon-table occupied has-guest");assert.equal(card.props.disabled,false);card.props.onClick();assert.ok(active.changes.includes("order"));
});

test("Salón carga desde una sesión nueva con offsets PostgreSQL y conserva las demás mesas",()=>{
 for(const startsAt of ["2026-11-28T18:00:00+00","2026-11-28T13:00:00-05","2026-11-28T23:00:00+05","2026-11-28T18:00:00Z","2026-11-28T13:00:00-05:00"," 2026-11-28T18:00:00.123+00 "]){
  const {tree}=render([table("01",{...reservation,startsAt}),table("02"),table("03",null,{id:"order",code:"PED-1",status:"nuevo",total:"10"})]);
  const cards=nodes(tree).filter(node=>node?.type==="button"&&node.props.className?.startsWith("salon-table "));
  assert.equal(cards.length,3);
  assert.match(cards[0].props["aria-label"],/espera hasta las 13:15/);
  assert.ok(nodes(cards[0]).includes("Reserva 13:00"));
  assert.equal(cards[0].props.disabled,true);
  assert.equal(cards[1].props.disabled,false);
  assert.equal(cards[2].props.disabled,false);
 }
});

test("la hora límite respeta tolerancia cero y el cruce de medianoche del local",()=>{
 for(const [startsAt,toleranceMinutes,expected] of [["2026-11-28T18:00:00+00",0,"13:00"],["2026-11-29T04:55:00+00",15,"00:10"]]){
  const {tree}=render([table("01",{...reservation,startsAt,toleranceMinutes})]);
  const card=nodes(tree).find(node=>node?.props?.className==="salon-table occupied awaiting has-guest");
  assert.ok(card.props["aria-label"].endsWith(`espera hasta las ${expected}`));
 }
});

test("una fecha inválida no rompe Salón ni libera la mesa reservada",()=>{
 for(const startsAt of ["","invalida"]){
  const {tree}=render([table("01",{...reservation,startsAt}),table("02")]);
  const card=nodes(tree).find(node=>node?.props?.className==="salon-table occupied awaiting has-guest");
  assert.equal(card.props.disabled,true);
  assert.match(card.props["aria-label"],/espera hasta las —/);
 }
});

test("el preaviso se muestra en mesas ocupadas y libres sin bloquear la atención ni alterar el conteo",()=>{
 const upcoming={...reservation,startsAt:new Date(Date.now()+30*60_000).toISOString()};
 const {tree,changes}=render([
  table("01",null,{id:"order",code:"PED-1",status:"nuevo",total:"45"},upcoming),
  table("02",null,null,upcoming),
 ]);
 const all=nodes(tree);
 const occupiedCard=all.find(node=>node?.props?.className==="salon-table occupied has-prenotice");
 const freeCard=all.find(node=>node?.props?.className==="salon-table free has-prenotice");
 assert.ok(occupiedCard,"la mesa ocupada muestra el preaviso al mozo");
 assert.ok(freeCard,"la mesa libre también avisa que comenzará una reserva");
 assert.equal(occupiedCard.props.disabled,false);
 assert.equal(freeCard.props.disabled,false);
 assert.match(occupiedCard.props["aria-label"],/en 30 min comenzará la reserva de Rosa Quispe/);
 assert.match(freeCard.props["aria-label"],/en 30 min comenzará la reserva de Rosa Quispe/);
 const preNoticeNode=nodes(occupiedCard).find(node=>node?.props?.startsAt===upcoming.startsAt&&node?.props?.customerName==="Rosa Quispe");
 assert.ok(preNoticeNode,"renderiza el componente de preaviso en la tarjeta");
 const freeStat=all.find(node=>node?.props?.className==="free");
 assert.ok(nodes(freeStat).some(node=>node?.type==="b"&&node.props.children===1),"la mesa libre con preaviso aún cuenta como libre");
 occupiedCard.props.onClick();
 assert.ok(changes.includes("order"),"la mesa ocupada sigue permitiendo abrir su cuenta");
 assert.equal(arrival.reservationPreNotice(upcoming.startsAt,Date.now()).label,"En 30 min");
});
