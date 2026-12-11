import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {runInNewContext} from "node:vm";
const require=createRequire(import.meta.url);
const ts=require("typescript");
const source=readFileSync(new URL("../src/modules/operations/salon/domain/occupation-time.ts",import.meta.url),"utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const sandboxModule={exports:{}};
runInNewContext(compiled,{module:sandboxModule,exports:sandboxModule.exports,Date,Number,Math});
const {formatTableOccupation}=sandboxModule.exports;

test("el tiempo parte de la apertura activa, no de la última edición del pedido",()=>{
 const opened="2026-10-11T10:00:00Z";
 assert.equal(formatTableOccupation(opened,Date.parse("2026-10-11T11:25:00Z")).label,"1 h 25 min");
 assert.equal(formatTableOccupation(opened,Date.parse("2026-10-11T10:00:00Z")).label,"0 min");
});
test("la hora de apertura con zona abreviada de PostgreSQL («+00») también se entiende",()=>{
 const result=formatTableOccupation("2026-10-11T10:00:00+00",Date.parse("2026-10-11T10:40:00Z"));
 assert.equal(result.known,true);
 assert.equal(result.label,"40 min");
});
test("las mesas abiertas durante días se identifican para revisión sin liberarlas",()=>{
 const result=formatTableOccupation("2026-10-05T12:00:00Z",Date.parse("2026-10-11T10:00:00Z"));
 assert.equal(result.label,"142 h 0 min");
 assert.equal(result.needsReview,true);
 assert.match(result.description,/Revisar/);
});
test("mesas con más de un día conservan sus minutos para cotejar el dashboard",()=>{
 const now=Date.parse("2026-12-06T10:00:00Z");
 const occupation=minutes=>formatTableOccupation(new Date(now-minutes*60000).toISOString(),now);
 assert.equal(occupation(33*60+45).label,"33 h 45 min");
 assert.equal(occupation(33*60+51).label,"33 h 51 min");
 assert.equal(occupation(24*60).label,"24 h 0 min");
 assert.equal(occupation(24*60).needsReview,true);
 assert.equal(occupation(24*60-1).needsReview,false);
 assert.match(occupation(33*60+51).description,/33 h 51 min/);
});
test("no se inventa una antigüedad sin una hora válida",()=>{
 for(const opened of [undefined,"","invalida","2026-10-12T12:00:00Z"]){
  assert.equal(formatTableOccupation(opened,Date.parse("2026-10-11T10:00:00Z")).label,"—");
  assert.equal(formatTableOccupation(opened,Date.parse("2026-10-11T10:00:00Z")).known,false);
 }
});
const arrivalSource=readFileSync(new URL("../src/shared/reservation-arrival.ts",import.meta.url),"utf8");
const arrivalModule={exports:{}};
runInNewContext(ts.transpileModule(arrivalSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module:arrivalModule,exports:arrivalModule.exports,Date,Number,Math,String});
const {reservationArrival}=arrivalModule.exports;

test("la tolerancia de la reserva corre de su valor configurado a cero",()=>{
 const starts="2026-11-28T20:30:00Z";
 const begin=reservationArrival(starts,15,Date.parse(starts));
 assert.equal(begin.label,"15:00");
 assert.equal(begin.fraction,1);
 assert.equal(begin.warning,false);
 const middle=reservationArrival(starts,15,Date.parse("2026-11-28T20:37:30Z"));
 assert.equal(middle.label,"7:30");
 assert.equal(middle.fraction,0.5);
 const late=reservationArrival(starts,15,Date.parse("2026-11-28T20:42:01Z"));
 assert.equal(late.label,"2:59");
 assert.equal(late.warning,true,"los últimos 3 minutos pasan a advertencia");
 const over=reservationArrival(starts,15,Date.parse("2026-11-28T20:46:00Z"));
 assert.equal(over.label,"0:00");
 assert.equal(over.expired,true);
 assert.equal(over.warning,false);
 assert.equal(reservationArrival(starts,90,Date.parse(starts)).label,"1:30:00");
 assert.equal(reservationArrival("invalida",15,Date.parse(starts)).expired,true,"sin hora válida no se inventa una espera");
});

test("la pantalla conserva el centrado, el polling parcial y estados semánticos",()=>{
 const page=readFileSync(new URL("../src/modules/operations/salon/presentation/salon-manager.tsx",import.meta.url),"utf8");
 assert.match(page,/meta:\{live:\["orders","kitchen","payments","salon","reservations"\],poll:10000\}/);
 assert.match(page,/refetchIntervalInBackground:false/);
 assert.match(page,/formatTableOccupation\(t\.occupiedSince,clock\)/);
 assert.match(page,/setInterval\(\(\)=>setClock\(Date\.now\(\)\),30000\)/);
 assert.match(page,/floor\.isError&&!floor\.data/);
 assert.match(page,/<Status tone=\{meta\.tone\} emphasis>\{meta\.label\}<\/Status>/,"estado operativo destacado y suave (2026-11-25): el plato es el único color pleno");
 assert.match(page,/<Status tone=\{tableMeta\.tone\} emphasis>\{tableMeta\.label\}<\/Status>/,"ocupación usa el mapeo central de Salón");
 const tableStatus=readFileSync(new URL("../src/modules/operations/salon/domain/table-status.ts",import.meta.url),"utf8");
 assert.match(tableStatus,/free:\{label:"Libre",tone:"gray"\}/,"Libre usa gris neutro, distinto de Entregado verde (aprobado 2026-12-11)");
 assert.doesNotMatch(page,/<Status tone="red">Ocupada<\/Status>/);
 assert.doesNotMatch(page,/className="salon-table-order-status"/);
 assert.match(page,/elapsed\?\.known&&<small className=\{`salon-table-elapsed/,"sin hora de apertura no se muestra «—»");
 assert.match(page,/<div className=\{`salon-table-stage\$\{elapsed\?\.known\?" has-time":""\}`\}>\s*\{\/\*[^*]*\*\/\}\s*\{elapsed\?\.known&&<small className=\{`salon-table-elapsed\$\{elapsed\.needsReview\?" is-stale":""\}`\} title=\{elapsed\.description\}><Icon name="clock" size=\{14\}\/>\{elapsed\.label\}<\/small>\}/,"el tiempo ocupada va con reloj en la esquina del casetón (opción B)");
 assert.doesNotMatch(page,/<b className="salon-table-total">\{money\(o\.total\)\}<\/b>\s*\{elapsed/,"el pie ya no lleva el tiempo bajo el importe");
 assert.match(page,/<small className="salon-table-caption">\{tableCaption\}<\/small>/,"bajo el plato: mozo, origen QR o capacidad");
 assert.match(page,/Mozo: \{o\.waiterName\?o\.waiterName\.split\(\/\\s\+\/\)\.slice\(0,2\)/,"mozo con nombre y primer apellido");
 assert.match(page,/<span className="salon-table-who">\{awaiting&&reservation\?`Reserva \$\{reservationTime\(reservation\.startsAt\)\}`:reservation\?\(t\.zone\|\|seats\):o\?\(o\.customerName\|\|t\.zone\|\|seats\):t\.zone\}<\/span>/,"a la espera la cabecera dice la hora; ya sentada, la zona como las demás mesas; si no, quién está o dónde");
 assert.match(page,/\{reservation\?<span className="salon-table-wait">\s*<span className="salon-table-guest"><span title=\{reservation\.customerName\}>\{reservation\.customerName\}<\/span><\/span>\s*<small className="salon-table-caption">\{tableCaption\}<\/small>/,"ya sentada, quien reservó sigue bajo el plato, sobre el mozo");
 assert.match(page,/customerName=\{reservation\.customerName\}/,"a la espera, el nombre de quien reservó va bajo la mesa");
 assert.match(page,/useFloorSchedule\(floor.data,receivedAt,floor.refetch\)/,"un solo reloj de red que conserva la recepción del snapshot");
 const wait=readFileSync(new URL("../src/modules/operations/salon/presentation/reservation-wait.tsx",import.meta.url),"utf8");
 assert.match(wait,/<span className="salon-table-guest"><Icon name="calendar" size=\{14\}\/><span title=\{customerName\}>\{customerName\}<\/span><\/span>\s*<small className="salon-table-caption">Tolerancia/,"nombre y cuenta regresiva juntos bajo el anillo");
 assert.match(page,/const plateSize=plate\.length<=3\?"is-short":plate\.length<=6\?"is-medium":"is-long"/,"el tamaño del nombre en el plato sigue a su largo");
 assert.match(page,/className=\{`salon-table-plate \$\{plateSize\}`\}/);
 assert.match(page,/<ReservationWait plate=\{plate\} plateClassName=\{`salon-table-plate is-awaiting \$\{plateSize\}`\}[^>]*\/>/,"la reserva a la espera muestra el anillo de tolerancia");
 assert.match(page,/\{reservation&&<span className=\{`salon-table-reserved\$\{viaQR\?" is-start":""\}`\}><Icon name="calendar" size=\{14\}\/><\/span>\}/,"la mesa sentada desde una reserva conserva el calendario sobre el plato");
 assert.match(page,/formatRegionalDateTime\(value,\{country:location\?\.country,timeZone:location\?\.timezone\}/,"la hora de la reserva usa la zona horaria del local");
 assert.match(page,/viaQR&&<span className="salon-table-qr"><Icon name="whatsapp"/,"el pedido QR por WhatsApp lleva su distintivo sobre el plato");
 assert.match(page,/new Intl\.Collator\("es",\{numeric:true,sensitivity:"base"\}\)/,"orden natural por número de mesa");
 assert.match(page,/\[\.\.\.floor\.data\?\.items\?\?\[\]\]\.sort\(\(a,b\)=>tableOrder\.compare\(a\.name,b\.name\)\)/);
 const order=new Intl.Collator("es",{numeric:true,sensitivity:"base"});
 assert.deepEqual(["08","09","01","10","2","Mesa 3"].sort(order.compare),["01","2","08","09","10","Mesa 3"]);
 assert.doesNotMatch(page,/collectedByNames/,"«Cobrado por» queda en el detalle de la mesa");
});

test("paleta de salón Dinely/Zillo: plato naranja, casetón gris y color semántico solo en estados",()=>{
 const css=readFileSync(new URL("../src/modules/operations/styles/salon.css",import.meta.url),"utf8");
 assert.match(css,/\.salon-table-stage\{[^}]*background:var\(--cloud-50\)/,"casetón gris claro en ocupadas: su único color pleno es el plato");
 assert.match(css,/\.salon-table\.free \.salon-table-stage\{background:var\(--surface\);box-shadow:inset 0 0 0 var\(--stroke-1\) var\(--line\)\}/,"casetón blanco con contorno en libres");
 assert.match(css,/\.salon-table-plate\{[^}]*background:var\(--primary-gradient\);color:var\(--surface\)/,"plato lleno en naranja cuando está ocupada");
 assert.match(css,/\.salon-table-plate\{[^}]*box-shadow:var\(--elevation-primary\)/,"el plato proyecta la sombra naranja del token de elevación");
 assert.match(css,/\.salon-table\.free \.salon-table-plate\{background:transparent;box-shadow:none;border:var\(--stroke-2\) dashed var\(--line-strong\)/,"plato vacío punteado en gris cuando está libre");
 assert.match(css,/\.salon-table-foot\{margin-top:auto;/,"pie sin banda de color");
 assert.match(css,/\.salon-table-total\{color:var\(--ink-950\)/,"el importe es un dato, no un acento");
 assert.match(css,/\.salon-table\{[^}]*border-radius:var\(--radius-card\)/,"las tarjetas usan el radio de tarjeta, no el de hoja");
 assert.match(css,/\.salon-table-plate\{[^}]*width:var\(--size-88\)/,"el plato llena el escenario (88 px)");
 assert.match(css,/\.salon-table:not\(:disabled\):hover\{border-color:var\(--line-strong\)\}/,"el borde se aviva al pasar el cursor");
 assert.doesNotMatch(css,/\.salon-table[^{]*::before/,"sin bandas ni filetes superiores en las tarjetas");
 assert.doesNotMatch(css,/\.salon-overview-stats[^{]*::before/,"la tira de resumen tampoco lleva filete superior");
 assert.match(css,/\.salon-table-go\{[^}]*background:var\(--cloud-100\);color:var\(--ink-600\)/,"el disco del pie es neutro en la ocupada: su único círculo vivo es el plato");
 assert.match(css,/\.salon-table\.free \.salon-table-go\{background:var\(--primary-gradient\);box-shadow:var\(--elevation-primary\);color:var\(--surface\)\}/,"«Abrir mesa» lleva el disco naranja de acción desde el reposo");
 assert.match(css,/\.salon-table\.free:hover \.salon-table-go\{background:var\(--primary-700\)\}/,"el disco libre se aviva en primary-700 al hover");
 assert.match(css,/\.salon-table-open\{color:var\(--ink-800\)/,"«Abrir mesa» en texto oscuro neutro");
 assert.match(css,/\.salon-grid\{display:grid;grid-template-columns:repeat\(auto-fill,minmax\(max\(var\(--size-212\),calc\(\(100% - var\(--space-4\) \* 3\) \/ 4\)\),1fr\)\)/,"como máximo cuatro mesas por fila");
 assert.match(css,/\.salon-overview-stats\{[^}]*grid-template-columns:repeat\(4,minmax\(0,1fr\)\)[^}]*gap:var\(--space-3\)/,"el resumen es un tablero de cuatro tarjetas iguales");
 assert.match(css,/\.salon-overview-stats>div\{[^}]*border:var\(--stroke-1\) solid var\(--line\);[^}]*border-radius:var\(--radius-card\);[^}]*box-shadow:var\(--elevation-1\)/,"cada indicador es una tarjeta con el mismo borde, radio y elevación");
 assert.match(css,/\.salon-overview-stats>div\{[^}]*align-items:flex-start/,"icono, cifra y rótulo comparten el eje izquierdo de la tarjeta");
 assert.match(css,/\.salon-overview-stats dd\{[^}]*display:flex;[^}]*align-items:center;[^}]*gap:var\(--space-2-5\)/,"icono y cifra comparten la misma fila, centrados");
 assert.match(css,/\.salon-overview-stats dd\{[^}]*order:1;[^}]*white-space:nowrap/,"la cifra es la protagonista y nunca se parte");
 assert.match(css,/\.salon-overview-stats dt\{[^}]*order:2;/,"el rótulo cierra la tarjeta, debajo de la cifra");
 assert.match(css,/\.salon-overview-stats dd>b\{font-weight:inherit;animation:salon-stat-pop var\(--duration-slow\) var\(--easing-out\)\}/,"la cifra remonta suave al refrescarse");
 assert.match(css,/\.salon-overview-stats dd>b\{animation:none\}/,"el remonte se apaga con prefers-reduced-motion");
 assert.doesNotMatch(css,/danger|brand-/,"el CSS local no tiñe contenedores de rojo o verde: los IconTile viven en el design system");
 const page=readFileSync(new URL("../src/modules/operations/salon/presentation/salon-manager.tsx",import.meta.url),"utf8");
 assert.match(page,/<dl className="salon-overview-stats" aria-label="Resumen del salón">/);
 assert.match(page,/<dd><IconTile name="grid" tone="navy" appearance="vivid"\/>/,"Mesas: navy sobre la cifra");
 assert.match(page,/<dd><IconTile name="check" tone="brand" appearance="vivid"\/>/,"Libres: indicador positivo del resumen, independiente del estado gris");
 assert.match(page,/<dd><IconTile name="utensils" tone="primary" appearance="vivid"\/>/,"Ocupadas: azul del plato");
 assert.match(page,/<dd><IconTile name="wallet" tone="sky" appearance="vivid"\/>/,"Consumo abierto: celeste de cuenta");
 assert.match(page,/<b key=\{freeCount\}>\{freeCount\}<\/b>/,"la cifra lleva key para remontar al cambiar");
 assert.match(css,/\.salon-overview-stats \.occupied dt\{color:var\(--primary-700\)\}/);
 assert.match(css,/\.salon-table-elapsed\.is-stale\{background:var\(--warning-50\);color:var\(--warning-800\)/);
 assert.match(css,/\.salon-table-stage\{position:relative;/,"el casetón ancla el reloj");
 assert.match(css,/\.salon-table-elapsed\{position:absolute;top:var\(--space-2\);right:var\(--space-2\);[^}]*border-radius:var\(--radius-pill\)/,"tiempo de atención en píldora, esquina superior derecha (Zillo)");
});
