import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const source=readFileSync(new URL("../src/modules/organizations/presentation/organization-admin.tsx",import.meta.url),"utf8");
const fiscal=source.slice(source.indexOf("export function FiscalManager"),source.indexOf("// Every enrolled profile"));
const dialog=source.slice(source.indexOf("function ProfileDialog"));

test("Impuestos oculta los tipos de cambio mientras ningún cobro convierte moneda",()=>{
 assert.doesNotMatch(fiscal,/Tipos de cambio|Nueva tasa|listRates|<Tabs /);
 assert.match(fiscal,/<PageHeader title="Impuestos"[^>]*action=\{canCreate&&<Button icon="plus" onClick=\{newProfile\}>Nuevo perfil<\/Button>\}/);
});

test("el perfil solo ofrece países habilitados y la moneda del país, sin elegirla",()=>{
 assert.match(fiscal,/const canCreate=canManage&&countries\.length>0/);
 assert.match(fiscal,/setDraft\(\{\.\.\.blankProfile,country:first\.code,currency:first\.defaultCurrency/);
 assert.match(dialog,/const countries=current\?\[current,\.\.\.available\]:available/);
 assert.match(dialog,/<FormField label="Moneda" help="Según el país\."[^>]*><Input readOnly tabIndex=\{-1\}/);
 assert.doesNotMatch(dialog,/register\("currency"\)/);
});

test("el interruptor de perfil predeterminado solo aparece con más de un perfil",()=>{
 assert.match(fiscal,/shared=\{\(profiles\.data\?\.total\?\?0\)>\(draft\.id\?1:0\)\}/);
 assert.match(dialog,/\{shared&&<label className="switch-row compact span-2"><input type="checkbox" \{\.\.\.register\("default"\)\}\/><span\/><b>Usar para locales nuevos<\/b><\/label>\}/);
 assert.doesNotMatch(source,/Perfil predeterminado de la empresa|" · Predeterminado"/);
});

test("Editar perfil agrupa jurisdicción e impuesto y muestra vista previa viva de cobro",()=>{
 assert.match(dialog,/title="Jurisdicción y moneda"/);
 assert.match(dialog,/title="Impuesto y régimen"/);
 assert.match(dialog,/className="profile-position-group"/);
 assert.match(dialog,/MoneyInput symbol="%" position="after"/);
 assert.match(dialog,/className="profile-preview-bar"/);
});
