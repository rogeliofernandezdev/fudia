import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const source=readFileSync(new URL("../src/modules/organizations/presentation/organization-admin.tsx",import.meta.url),"utf8");
const fiscal=source.slice(source.indexOf("export function FiscalManager"),source.indexOf("// Every enrolled profile"));
const dialog=source.slice(source.indexOf("function ProfileDialog"));

test("Fiscal y moneda oculta los tipos de cambio mientras ningún cobro convierte moneda",()=>{
 assert.doesNotMatch(fiscal,/Tipos de cambio|Nueva tasa|listRates|<Tabs /);
 assert.match(fiscal,/<PageHeader title="Fiscal y moneda"[^>]*action=\{canCreate&&<Button icon="plus" onClick=\{newProfile\}>Nuevo perfil<\/Button>\}/);
});

test("el perfil solo ofrece países habilitados y la moneda del país, sin elegirla",()=>{
 assert.match(fiscal,/const canCreate=canManage&&countries\.length>0/);
 assert.match(fiscal,/setDraft\(\{\.\.\.blankProfile,country:first\.code,currency:first\.defaultCurrency/);
 assert.match(dialog,/const countries=current\?\[current,\.\.\.available\]:available/);
 assert.match(dialog,/<FormField label="Moneda" help="Según el país\."[^>]*><Input readOnly tabIndex=\{-1\}/);
 assert.doesNotMatch(dialog,/register\("currency"\)/);
});
