import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require=createRequire(import.meta.url);
const root=new URL("../src/",import.meta.url);
function compile(path,resolve,globals={}){
 const exports={};
 vm.runInNewContext(ts.transpileModule(readFileSync(new URL(path,root),"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:resolve,...globals});
 return exports;
}

test("listPurchaseInventoryAll recorre las páginas hasta total y concatena los artículos",async()=>{
 const calls=[];
 const api=compile("modules/supply/purchases/infrastructure/purchases-api.ts",name=>name==="@/shared/api/client"?{apiFetch:async path=>{
  calls.push(path);
  const page=Number(/page=(\d+)/.exec(path)?.[1]??1);
  return page===1?{items:[{id:"pollo",name:"Pollo entero"},{id:"sal",name:"Sal"}],total:3}:{items:[{id:"tomate",name:"Tomate"}],total:3};
 }}:require(name),{URLSearchParams});
 const result=await api.listPurchaseInventoryAll();
 assert.equal(result.items.length,3);
 assert.equal(result.items.map(item=>item.id).join(","),"pollo,sal,tomate");
 assert.deepEqual(calls,["purchase-inventory-items?q=&page=1&pageSize=100","purchase-inventory-items?q=&page=2&pageSize=100"]);
});

test("el editor de órdenes usa el catálogo completo y recuerda los artículos elegidos en la sesión",()=>{
 const source=readFileSync(new URL("modules/supply/purchases/presentation/purchases-page.tsx",root),"utf8");
 assert.ok(source.includes("queryFn:()=>listPurchaseInventoryAll()"),"el catálogo del editor recorre todas las páginas");
 assert.ok(source.includes("setSessionItems(current=>current.some(existing=>existing.id===item.id)?current:[...current,item])"),"un artículo elegido se resuelve sin esperar el refresco");
 assert.equal(source.includes('"Artículo no disponible"'),true,"la etiqueta sigue existiendo solo para artículos realmente inexistentes");
});
