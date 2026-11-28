import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import ts from "typescript";
const require=createRequire(import.meta.url);
const source=readFileSync(new URL("../src/modules/operations/salon/presentation/salon-manager.tsx",import.meta.url),"utf8");
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
function render(tables){
 const exports={},changes=[];
 vm.runInNewContext(code,{exports,Date,Intl,require:name=>{
  if(name.endsWith(".css"))return{};
  if(name==="react")return{useState:initial=>[typeof initial==="function"?initial():initial,value=>changes.push(value)],useEffect:()=>{},useCallback:fn=>fn};
  if(name==="react/jsx-runtime")return require(name);
  if(name==="@tanstack/react-query")return{useQueryClient:()=>({invalidateQueries:()=>Promise.resolve()}),useQuery:options=>options.queryKey[0]==="salon-floor"?{data:{items:tables},isLoading:false,isError:false}:{},useMutation:()=>({})};
  if(name==="@/providers/session-context")return{useSession:()=>({can:()=>true,user:{id:"waiter"}})};
  if(name==="@/providers/feedback-provider")return{useFeedback:()=>({notify:()=>{}})};
  if(name==="@/providers")return{useMoney:()=>value=>String(value)};
  if(name.endsWith("/occupation-time"))return{formatTableOccupation:()=>null};
  if(name.endsWith("/use-order-deep-link"))return{useOrderDeepLink:()=>{}};
  if(name.endsWith("/order-meta"))return{statusMeta:{nuevo:{label:"Sin enviar",tone:"gray"}}};
  return new Proxy({},{get:(_,key)=>String(key)});
 }});
 return{tree:exports.SalonManager(),changes};
}
function nodes(root){return[root,...(Array.isArray(root)?root:root?.props?.children?Array.isArray(root.props.children)?root.props.children:[root.props.children]:[]).flatMap(child=>typeof child==="object"&&child?nodes(child):[child])].filter(Boolean)}
const table=(id,reservation,order=null)=>({id,name:id,zone:"Salón",seats:4,reservation,order});
const reservation={id:"reservation",customerName:"Rosa Quispe",startsAt:"2026-11-28T18:00:00Z",endsAt:"2026-11-28T19:30:00Z",status:"confirmed"};

test("la mesa reservada identifica al cliente, bloquea la apertura y no cuenta como libre",()=>{
 const {tree,changes}=render([table("01",reservation),table("02")]);
 const all=nodes(tree),card=all.find(node=>node?.props?.className==="salon-table occupied");
 assert.ok(card);assert.equal(card.props.disabled,true);assert.match(card.props["aria-label"],/reserva de Rosa Quispe/);
 const content=nodes(card);assert.ok(content.includes("Reserva de Rosa Quispe"));assert.ok(content.includes("Reservada"));assert.ok(content.includes("Esperando al cliente"));
 card.props.onClick();assert.equal(changes.length,0,"una tarjeta obsoleta tampoco abre una comanda reservada");
 const free=all.find(node=>node?.props?.className==="free");assert.ok(nodes(free).some(node=>node?.type==="b"&&node.props.children===1));
});
test("ubicar al cliente habilita su comanda y precarga el nombre de la reserva",()=>{
 const {tree,changes}=render([table("01",{...reservation,status:"seated"})]);
 const card=nodes(tree).find(node=>node?.props?.className==="salon-table occupied");
 const occupied=nodes(tree).find(node=>node?.props?.className==="occupied");assert.ok(nodes(occupied).some(node=>node?.type==="b"&&node.props.children===1));
 assert.equal(card.props.disabled,false);assert.ok(nodes(card).includes("En mesa"));card.props.onClick();
 const draft=changes.find(value=>value?.tableId==="01");assert.equal(draft.customerName,"Rosa Quispe");
});
test("una mesa atendida vuelve libre y la reserva no oculta el detalle de una cuenta abierta",()=>{
 const free=render([table("01")]);const freeCard=nodes(free.tree).find(node=>node?.props?.className==="salon-table free");
 assert.equal(freeCard.props.disabled,false);assert.ok(nodes(freeCard).includes("Libre"));freeCard.props.onClick();assert.ok(free.changes.some(value=>value?.tableId==="01"));
 const active=render([table("02",reservation,{id:"order",code:"PED-1",status:"nuevo",total:"10"})]);
 const card=nodes(active.tree).find(node=>node?.props?.className==="salon-table occupied");assert.equal(card.props.disabled,false);card.props.onClick();assert.ok(active.changes.includes("order"));
});
