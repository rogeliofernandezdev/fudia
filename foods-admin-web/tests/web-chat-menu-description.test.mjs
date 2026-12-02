import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const helper={};
vm.runInNewContext(ts.transpileModule(readFileSync("src/shared/format/plain-text.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:helper});
const chat=readFileSync("src/modules/concierge-web/presentation/restaurant-chat.tsx","utf8");

test("la carta del chat muestra la descripción sin etiquetas del editor",()=>{
 assert.equal(helper.plainText("<p>sopa con arrocillo y menudencias</p>"),"sopa con arrocillo y menudencias");
 assert.equal(helper.plainText("<p>Lomo &amp; papas</p><p>con arroz</p>"),"Lomo & papas con arroz");
 assert.match(chat,/plainText\(item\.description\)/);
 assert.doesNotMatch(chat,/<p>\{item\.description\}<\/p>/);
});
