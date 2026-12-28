import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const src=(path)=>readFileSync(new URL(`../src/${path}`,import.meta.url),"utf8");

function loadTs(path){
 const compiled=ts.transpileModule(src(path),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const context={exports:{}};
 vm.runInNewContext(compiled,context);
 return context.exports;
}

test("etiqueta de días de prueba distingue singular, plural y ausencia",()=>{
 const {trialDaysLabel}=loadTs("modules/platform/domain/subscription-status.ts");
 assert.equal(trialDaysLabel(0),"No");
 assert.equal(trialDaysLabel(0,"No incluida"),"No incluida");
 assert.equal(trialDaysLabel(1),"1 día");
 assert.equal(trialDaysLabel(1,"No incluida"),"1 día");
 assert.equal(trialDaysLabel(14),"14 días");
});

test("Primer local no anida GeographicFields dentro de form-field y saca Propinas de form-grid",()=>{
 const page=src("modules/platform/presentation/platform-onboarding-page.tsx");
 const css=src("modules/platform/presentation/platform-onboarding.css");
 const tipsCss=src("modules/operations/tips/presentation/tips.css");

 assert.doesNotMatch(page,/className=\{"form-field span-2"[\s\S]*?<GeographicFields/,"GeographicFields (.span-2) dentro de .form-field creaba una grilla implícita de 2 columnas que achicaba el mapa");
 assert.match(page,/<LocationMap[^>]*addressError=\{err\("address"\)\}/,"el error de dirección se delega al componente de mapa");
 assert.match(page,/className="onboarding-tips-section"/,"Propinas vive fuera de .form-grid para que .form-grid label/input no deformen los controles");
 assert.match(page,/<label className="tip-toggle">/,"la activación de propinas usa el interruptor compartido del módulo");
 assert.doesNotMatch(css,/\.form-grid \.span-2\b/,"span-2 solo aplica a hijos directos de .form-grid");
 assert.match(css,/\.form-grid>\.span-2\{grid-column:span 2\}/);
 assert.doesNotMatch(css,/\.tip-checkbox\b/,"los estilos de tip-checkbox pertenecen a tips.css");
 assert.match(tipsCss,/\.tip-checkbox>input\{[^}]*width:var\(--size-18\)/,"tip-checkbox fija el ancho del input para no expandirse al 100 %");
});
