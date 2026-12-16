import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import ts from "typescript";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";

const require=createRequire(import.meta.url);
function load(file){
 const exports={};
 vm.runInNewContext(ts.transpileModule(readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText,{exports,Intl,Date,require:name=>{
  if(name==="@/design-system")return{Status:({tone,children})=>React.createElement("span",{className:`status ${tone}`},children)};
  if(name==="@/shared/reservation-status")return load("src/shared/reservation-status.ts");
  if(name==="@/shared/i18n/regional-format")return load("src/shared/i18n/regional-format.ts");
  if(name.endsWith(".css"))return{};
  return require(name);
 }});return exports;
}
const {ReservationCard}=load("src/modules/concierge-web/presentation/reservation-card.tsx");
const base={country:"PE",organizationName:"Restaurante de prueba",locationName:"Miraflores",locationAddress:"Av. Pardo 123",locationPhone:"51999999999",customerName:"María Fernanda Huamán de la Cruz",customerPhone:"51987654321",date:"2026-12-08",time:"19:30",endDate:"2026-12-08",endTime:"21:00",durationMinutes:90,guests:4,tableName:"Mesa 3",tableZone:"Terraza",notes:"Cerca de la ventana",timezone:"America/Lima",status:"confirmed",depositAmount:"25.00",depositStatus:"pending",currencySymbol:"S/",currencyDecimals:2,currencyPosition:"before",toleranceMinutes:15};
const render=overrides=>renderToStaticMarkup(React.createElement(ReservationCard,{reservation:{...base,...overrides},createdAt:1796713200}));

test("la reserva confirmada muestra sus datos reales y el estado central aprobado",()=>{
 const html=render({});
 for(const text of ["Reserva confirmada",'class="status blue"',"Confirmada","Restaurante de prueba","Miraflores","Av. Pardo 123","martes","2026","19:30 – 21:00","90 minutos",base.customerName,"4 personas","Mesa 3","Terraza",base.customerPhone,"S/ 25.00","Por cobrar en el local","Tolerancia 15 min o su reserva se cancelará automáticamente.","Tu reserva se realizó con éxito.",base.notes])assert.ok(html.includes(text),text);
 assert.ok(!html.includes("debe confirmarla"));
 assert.doesNotMatch(html,/CJ-|RES-|RESERVA-/);
});
test("el modo manual y la reserva sin garantía tienen texto y estado explícitos",()=>{
 const html=render({status:"pending",depositAmount:"0.00",depositStatus:"none",guests:1,notes:""});
 for(const text of ["Tu reserva",'class="status orange"',"Pendiente","Sin garantía","1 persona","Tu reserva se realizó con éxito.","Tolerancia 15 min o su reserva se cancelará automáticamente.","debe confirmarla antes de tu visita"])assert.ok(html.includes(text),text);
 assert.ok(!html.includes("Por cobrar")&&!html.includes("Indicaciones")&&!html.includes("Tu mesa quedó reservada"));
});
test("la tarjeta conserva fin al día siguiente, moneda del local y contenido escapado",()=>{
 const html=render({time:"23:30",endDate:"2026-12-09",endTime:"01:00",currencyPosition:"after",currencySymbol:"USD",customerName:'<img src=x onerror="alert(1)">',notes:"<script>alert(1)</script>"});
 assert.ok(html.includes("9 de diciembre")&&html.includes("25.00 USD"));
 assert.ok(html.includes("&lt;img")&&html.includes("&lt;script&gt;"));
 assert.ok(!html.includes("<script>")&&!html.includes("<img src=x"));
});

test("el resumen ofrece Confirmar reserva, permite modificar y no inventa un estado guardado",()=>{
 const details=Object.fromEntries(Object.entries(base).filter(([key])=>!["status","tableName","tableZone","depositStatus"].includes(key)));
 const props={preview:true,automatic:true,reservation:details,onConfirm:()=>{},onModify:()=>{},onClose:()=>{}};
 const html=renderToStaticMarkup(React.createElement(ReservationCard,{...props,busy:false}));
 assert.ok(html.includes("Confirmar reserva")&&html.includes("Modificar datos")&&html.includes("Ocultar reserva"));
 assert.ok(html.includes("automáticamente si la mesa sigue disponible"));
 assert.ok(!html.includes('class="status')&&!html.includes("Mesa 3"));
 const busy=renderToStaticMarkup(React.createElement(ReservationCard,{...props,busy:true}));
 assert.ok(busy.includes("Confirmando…")&&busy.includes('disabled=""'));
});

test("guardar la política envía true y false sin consultas adicionales",async()=>{
 const source=readFileSync("src/modules/organizations/infrastructure/organizations-api.ts","utf8"),exports={},calls=[];
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports,require:name=>name==="@/shared/api/client"?{apiFetch:async(path,init)=>{calls.push({path,...init})}}:require(name)});
 for(const value of [true,false])await exports.saveLocation({id:"local",name:"Principal",code:"",reservationAutoConfirm:value,reservationToleranceMinutes:15,reservationDepositEnabled:false});
 assert.equal(calls.length,2);assert.equal(JSON.parse(calls[0].body).reservationAutoConfirm,true);assert.equal(JSON.parse(calls[1].body).reservationAutoConfirm,false);
 assert.equal(calls[0].path,"locations/local");
});
