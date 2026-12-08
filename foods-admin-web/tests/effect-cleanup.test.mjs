import test from "node:test";
import assert from "node:assert/strict";
import {readdirSync,readFileSync,statSync} from "node:fs";
import {join,relative} from "node:path";

const root=new URL("../src/",import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,"$1");
function walk(dir){
  return readdirSync(dir).flatMap(name=>{
    const path=join(dir,name);
    return statSync(path).isDirectory()?walk(path):/\.(ts|tsx)$/.test(name)?[path]:[];
  });
}
const files=walk(root).map(path=>({path:relative(root,path).replaceAll("\\","/"),source:readFileSync(path,"utf8")}));
const count=(source,pattern)=>(source.match(pattern)??[]).length;

/**
 * Escuchas que viven a propósito toda la pestaña o mueren con su EventSource:
 * - web-audio: un solo AudioContext por página que se habilita con el primer gesto;
 * - event-stream: las escuchas del EventSource se cierran con `source.close()`.
 */
const permanentListeners=new Map([["shared/audio/web-audio.ts",3],["shared/live/event-stream.ts",4]]);

test("rendimiento: toda escucha de ventana o documento se retira al desmontar (FE-10)",()=>{
  const leaks=files.flatMap(({path,source})=>{
    const extra=count(source,/addEventListener\(/g)-count(source,/removeEventListener\(/g);
    return extra>(permanentListeners.get(path)??0)?[`${path}: ${extra} escucha(s) sin retirar`]:[];
  });
  assert.deepEqual(leaks,[]);
});

test("rendimiento: intervalos, observadores y canales se cierran",()=>{
  const leaks=files.flatMap(({path,source})=>{
    const found=[];
    if(count(source,/setInterval\(/g)>count(source,/clearInterval\(/g))found.push(`${path}: setInterval sin clearInterval`);
    if(/new (ResizeObserver|IntersectionObserver|MutationObserver)\(/.test(source)&&!/\.disconnect\(\)/.test(source))found.push(`${path}: observador sin disconnect`);
    if(count(source,/new BroadcastChannel\(/g)>count(source,/\.close\(\)/g))found.push(`${path}: BroadcastChannel sin close`);
    if(/new EventSource\(/.test(source)&&path!=="shared/live/event-stream.ts")found.push(`${path}: EventSource fuera de openEventStream`);
    return found;
  });
  assert.deepEqual(leaks,[]);
});

test("rendimiento: ningún efecto vuelve a pedir datos por su cuenta; TanStack Query decide cuándo",()=>{
  const offenders=files.filter(({source})=>/useEffect\(\(\)=>\{?[^;]{0,300}(\.refetch\(|invalidateQueries\(|refetchQueries\(|\bfetch\()/.test(source)).map(({path})=>path);
  assert.deepEqual(offenders,[]);
});

test("rendimiento: los relojes de un segundo viven en el elemento que los muestra",()=>{
  const ticking=files.filter(({source})=>/setInterval\(.*,\s*1000\)/.test(source)).map(({path})=>path).sort();
  assert.deepEqual(ticking,["modules/delivery-panel/presentation/use-ticking-clock.ts"]);
  assert.match(files.find(file=>file.path==="modules/operations/salon/presentation/reservation-wait.tsx").source,/const now=useReservationClock/);
  assert.doesNotMatch(files.find(file=>file.path==="modules/operations/salon/presentation/salon-manager.tsx").source,/useReservationClock/);
  assert.match(files.find(file=>file.path==="modules/delivery-panel/presentation/dispatch-workspace.tsx").source,/function OfferCountdown\(\{order,receivedAt\}[^)]*\)\{\s*const clock=useTickingClock\(true,receivedAt\)/,"la cuenta regresiva no re-renderiza la lista");
});
