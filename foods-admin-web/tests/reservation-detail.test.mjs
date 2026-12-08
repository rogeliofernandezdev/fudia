import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import ts from "typescript";

const require=createRequire(import.meta.url);
const root=new URL("../",import.meta.url);
const read=file=>readFileSync(new URL(file,root),"utf8");

function loadDetailDialog(){
  const source=read("src/modules/operations/reservations/presentation/reservation-detail-dialog.tsx");
  const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const exports={};
  const h=React.createElement;
  const Dialog=({children,className})=>h("div",{className,"data-dialog":"true"},children);
  const ModalHeader=({title})=>h("header",{className:"modal-header"},h("h2",null,title));
  const ModalFooter=({children})=>h("footer",{className:"modal-footer"},children);
  const Button=({children,action,kind,icon})=>h("button",{"data-action":action,"data-kind":kind,"data-icon":icon},children);
  const Icon=({name})=>h("svg",{"data-icon":name});
  const IconTile=({name,tone,appearance})=>h("span",{className:`icon-tile ${tone}${appearance==="vivid"?" vivid":""}`,"data-icon":name});
  const Status=({tone,children})=>h("span",{className:`status ${tone}`},children);
  const Tag=({children,icon})=>h("span",{className:"tag","data-icon":icon},children);
  const DetailHero=({title,status,meta})=>h("section",{className:"detail-hero"},h("h3",null,title),status,meta&&h("p",null,meta));
  const DetailContact=({icon,name,detail,actions})=>h("section",{className:"detail-contact","data-icon":icon},h("b",null,name),detail&&h("small",null,detail),actions);
  const DetailTimeline=({steps,label})=>h("ol",{className:"detail-timeline","aria-label":label},steps.map(step=>h("li",{key:step.key,"data-state":step.state},h("b",null,step.title),step.time&&h("span",null,step.time),step.description&&h("small",null,step.description),step.aside&&h("strong",null,step.aside))));
  const parseReservationDate=value=>new Date(value.trim().replace(/(T\d{2}:\d{2}:\d{2}(?:\.\d+)?)([+-]\d{2})$/,"$1$2:00"));
  vm.runInNewContext(code,{
    exports,
    Date,
    require:name=>{
      if(name==="react/jsx-runtime")return require(name);
      if(name==="@/design-system/dialog")return{Dialog};
      if(name==="@/design-system")return{Button,DetailContact,DetailHero,DetailTimeline,Icon,IconTile,ModalFooter,ModalHeader,Status,Tag};
      if(name==="../domain/reservation-schema")return{parseReservationDate};
      if(name==="../domain/reservation-clock")return{reservationToleranceLabel:()=>""};
      if(name==="./use-reservation-clock")return{useReservationClock:()=>Date.now()};
      throw new Error(`Unexpected import: ${name}`);
    },
  });
  return exports.ReservationDetailDialog;
}

const ReservationDetailDialog=loadDetailDialog();

const baseReservation={
  id:"res-1",
  customerName:"Juan Perez",
  customerPhone:"999888777",
  startsAt:"2026-12-01T13:30:00+00",
  guests:2,
  durationMinutes:15,
  toleranceMinutes:15,
  depositAmount:"10.00",
  depositStatus:"pending",
  depositMethodName:"",
  depositDocument:"",
  tableId:"table-1",
  tableName:"Mesa 1",
  tableZone:"Salón",
  tableSeats:4,
  status:"no_show",
  expired:true,
  expiredAt:"2026-12-01T13:45:00+00",
  createdByName:"Ana Ruiz",
  notes:"Cumpleaños en terraza",
  createdAt:"2026-12-01T08:13:00+00",
  updatedAt:"2026-12-01T13:45:00+00",
};

test("el calendario abre el detalle de cualquier reserva y limita la edición autorizada",()=>{
  const page=read("src/modules/operations/reservations/presentation/reservations-page.tsx");
  assert.match(page,/<ReservationCalendar[\s\S]*onOpen=\{setDetailTarget\}/);
  assert.doesNotMatch(page,/DataTable|Vista de reservas/);
  assert.match(page,/onEdit:canEditReservation\(activeDetail,serverClockTime\(clock\)\)\?/);
  assert.match(page,/<ReservationDetailDialog[\s\S]*actions=\{canManage\?/);
});

test("una reserva vencida presenta resumen en 3 columnas, teléfono agrupado, garantía no cobrada, seguimiento y sin footer",()=>{
  const html=renderToStaticMarkup(React.createElement(ReservationDetailDialog,{
    reservation:baseReservation,
    status:{label:"No asistió",tone:"gray"},
    waitUntil:"2026-12-01T13:45:00.000Z",
    formatMoney:v=>`S/ ${v.toFixed(2)}`,
    formatDate:v=>v.includes("08:13")?"1 dic. 2026, 3:13 a. m.":v.includes("13:45")?"1 dic. 2026, 8:45 a. m.":"1 dic. 2026, 8:30 a. m.",
    formatTime:()=>"8:45 a. m.",
    actions:{onConfirm:()=>{},onEdit:()=>{},onCancel:()=>{}},
    close:()=>{},
  }));
  assert.match(html,/Detalle de reserva/);
  assert.match(html,/Juan Perez/);
  assert.match(html,/No asistió/);
  assert.match(html,/1 dic\. 2026, 8:30 a\. m\. – 8:45 a\. m\./);
  assert.match(html,/Mesa 1.*Salón · 4 sillas/);
  assert.match(html,/2 personas.*Duración: 15 min/);
  assert.match(html,/15 min.*Venció 8:45 a\. m\./);
  assert.match(html,/999 888 777/);
  assert.match(html,/href="tel:999888777"/);
  assert.match(html,/Registrada por Ana Ruiz · 1 dic\. 2026, 3:13 a\. m\./);
  assert.match(html,/No se llegó a cobrar/);
  assert.match(html,/S\/ 10\.00/);
  assert.match(html,/Cumpleaños en terraza/);
  assert.match(html,/Seguimiento/);
  assert.match(html,/Reserva registrada/);
  assert.match(html,/Cancelada automáticamente/);
  assert.match(html,/class="reservation-detail-card is-warning-muted"/);
  assert.match(html,/class="reservation-detail-section outcome-warning"/);
  assert.match(html,/class="icon-tile primary" data-icon="tables"/);
  assert.match(html,/class="icon-tile brand" data-icon="users"/);
  assert.doesNotMatch(html,/<footer/,"una reserva cerrada no muestra acciones ni botón Cerrar en el pie");
});

test("una reserva con garantía retenida y cuenta vinculada muestra metadatos de cobro, boleta y omite notas vacías",()=>{
  const html=renderToStaticMarkup(React.createElement(ReservationDetailDialog,{
    reservation:{
      ...baseReservation,
      status:"attended",
      expired:false,
      guests:1,
      customerPhone:"",
      notes:"",
      depositAmount:"50.00",
      depositStatus:"retained",
      depositMethodName:"Yape",
      depositRegisterName:"Caja Principal",
      depositReference:"356723774",
      depositPaidByName:"Carlos Vega",
      depositPaidAt:"2026-12-01T10:00:00+00",
      depositDocument:"B001-245",
      orderId:"ord-1",
      orderCode:"PED-128",
      orderTotal:"148.00",
    },
    status:{label:"Asistió",tone:"green"},
    waitUntil:"2026-12-01T13:45:00.000Z",
    formatMoney:v=>`S/ ${v.toFixed(2)}`,
    formatDate:()=>"1 dic. 2026, 8:30 a. m.",
    formatTime:()=>"8:45 a. m.",
    close:()=>{},
  }));
  assert.match(html,/Sin teléfono registrado/);
  assert.doesNotMatch(html,/href="tel:/);
  assert.match(html,/Retenida en el local/);
  assert.match(html,/Yape/);
  assert.match(html,/Caja Principal/);
  assert.match(html,/356723774/);
  assert.match(html,/Carlos Vega/);
  assert.match(html,/B001-245/);
  assert.match(html,/PED-128/);
  assert.match(html,/S\/ 148\.00/);
  assert.match(html,/Garantía cobrada/);
  assert.match(html,/Asistió y completó su cuenta/);
  assert.match(html,/class="reservation-detail-card is-primary"/);
  assert.match(html,/class="reservation-detail-section outcome-brand"/);
  assert.doesNotMatch(html,/Notas de la reserva|Sin notas/,"sin notas no agrega un bloque vacío");
});

test("una reserva activa ofrece acciones de flujo en el pie sin botón Cerrar",()=>{
  const html=renderToStaticMarkup(React.createElement(ReservationDetailDialog,{
    reservation:{
      ...baseReservation,
      status:"confirmed",
      expired:false,
      depositAmount:"0.00",
      depositStatus:"none",
    },
    status:{label:"Confirmada",tone:"blue"},
    waitUntil:"2026-12-01T13:45:00.000Z",
    formatMoney:v=>`S/ ${v.toFixed(2)}`,
    formatDate:()=>"1 dic. 2026, 8:30 a. m.",
    formatTime:()=>"8:45 a. m.",
    actions:{onSeat:()=>{},onEdit:()=>{},onCancel:()=>{}},
    close:()=>{},
  }));
  assert.match(html,/Sin garantía configurada para esta reserva\./);
  assert.match(html,/Reserva confirmada/);
  assert.match(html,/Esperando llegada/);
  assert.match(html,/<footer class="modal-footer">/);
  assert.match(html,/data-action="cancel-record"[^>]*>Cancelar</);
  assert.match(html,/Editar/);
  assert.match(html,/Ubicar en mesa/);
  assert.doesNotMatch(html,/>Cerrar</);
});
