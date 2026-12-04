// Production ReportsPage with isolated data; no backend or restaurant writes.
// node tests/helpers/reports-preview.mjs, then http://localhost:5197
import {build} from "esbuild";
import {readFile,readdir,mkdir} from "node:fs/promises";
import {createServer} from "node:http";
import {resolve} from "node:path";

const root=process.cwd(),output=resolve(root,".cache/reports-preview");
await mkdir(output,{recursive:true});
const providers=`
import {useSyncExternalStore} from 'react';
const subscribe=fn=>{window.addEventListener('preview-location',fn);return()=>window.removeEventListener('preview-location',fn)};
export function useSession(){const id=useSyncExternalStore(subscribe,()=>document.querySelector('#preview-local')?.value||'centro');return {location:{id,name:id==='centro'?'Local Centro':'Local Miraflores',country:'PE',timezone:'America/Lima'},organization:{id:'preview'},user:{platformAdmin:true},modules:{reportes:true,recetas:true,inventario:true},can:()=>true}}
export const useFeedback=()=>({notify(){}});
`;
const api=`
export async function getBusinessReport(key,params={}){
 const mode=new URLSearchParams(location.search).get('mode');
 if(mode==='loading')return new Promise(()=>{});
 if(mode==='error')throw new Error('No pudimos conectar. Vuelve a intentarlo.');
 const local=document.querySelector('#preview-local')?.value||'centro';
 const meta={reportKey:key,channel:params.channel||"",channelOptions:[{value:"salon",label:"Salón"},{value:"recojo",label:"Recojo en local"},{value:"delivery",label:"Delivery"}],from:'2026-12-01',to:'2026-12-03',timezone:'America/Lima',country:'PE',currency:'PEN',currencySymbol:'S/',currencyPosition:'prefix',currencyDecimals:2,organizationName:'Restaurante de prueba',locationName:local==='centro'?'Local Centro':'Local Miraflores',generatedAt:'2026-12-03T20:00:00Z'};
 const names=['Lomo saltado','Ají de gallina','Menú ejecutivo','Chicha morada','Arroz con mariscos'];
 const products=mode==='empty'?[]:names.map((name,i)=>({name:mode==='long'?name+' de la casa con acompañamientos para compartir y presentación especial':name,categoryName:i===3?'Bebidas':'Platos',quantity:String(20-i*2),salesNet:String(500-i*50),refunds:'0',costedSales:i===4?'0':String(500-i*50),recordedCost:i===4?'0':String(150-i*10),grossMargin:i===4?null:String(350-i*40),marginPercent:i===4?null:70-i*2,uncostedSales:i===4?'300':'0',uncostedLines:i===4?1:0}));
 const summary={salesNet:mode==='empty'?'0':local==='centro'?'2000':'1500',refunds:'20',costedSales:'1700',recordedCost:'540',grossMargin:mode==='unknown'||mode==='empty'?null:'1160',marginPercent:mode==='unknown'||mode==='empty'?null:68.24,uncostedSales:'300',uncostedLines:mode==='empty'?0:1,costedLines:mode==='unknown'||mode==='empty'?0:4,wasteCost:mode==='empty'?'0':'18',staffCost:mode==='empty'?'0':'9'};
 if(mode==='unknown')for(const row of products){row.grossMargin=null;row.marginPercent=null;row.uncostedLines=1;row.uncostedSales=row.salesNet;row.costedSales='0';row.recordedCost='0'}
 return {meta,profitability:{summary,products,categories:products.map(row=>({...row,name:row.categoryName}))},sales:{summary:{salesNet:'2000',grossCollected:'2020',refundsTotal:'20',tipsTotal:'30',deliveryFees:'15',paidOrders:20,averageTicket:'100'},byDay:[],byChannel:[],byPaymentMethod:[]}};
}`;
await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import {QueryClient,QueryClientProvider} from '@tanstack/react-query';import {ReportsPage} from './src/modules/reports/presentation/reports-page';const client=new QueryClient({defaultOptions:{queries:{retry:false}}});createRoot(document.getElementById('root')).render(<QueryClientProvider client={client}><ReportsPage/></QueryClientProvider>);`,loader:"jsx",resolveDir:root},bundle:true,outfile:resolve(output,"bundle.js"),platform:"browser",jsx:"automatic",alias:{"@":resolve(root,"src")},define:{"process.env.NODE_ENV":'"development"',"process.env":"{}"},plugins:[{name:"reports-fixture",setup(builder){
 builder.onResolve({filter:/^@\/providers(?:\/.*)?$/},()=>({path:"providers",namespace:"fixture"}));
 builder.onResolve({filter:/reports-api$/},()=>({path:"reports-api",namespace:"fixture"}));
 builder.onResolve({filter:/^next\/dynamic$/},()=>({path:"dynamic",namespace:"fixture"}));
 builder.onLoad({filter:/.*/,namespace:"fixture"},({path})=>({contents:path==='providers'?providers:path==='reports-api'?api:'export default ()=>()=>null;',loader:"js",resolveDir:root}));
}}],logLevel:"warning"});
const cssFiles=(await readdir(resolve(root,".next/static/css"))).filter(file=>file.endsWith('.css'));
const css=(await Promise.all(cssFiles.map(file=>readFile(resolve(root,".next/static/css",file),'utf8')))).join('\n').replaceAll('.report-','.report-previous-')+'\n'+await readFile(resolve(root,'src/modules/reports/presentation/reports.css'),'utf8');
const media=await readdir(resolve(root,".next/static/media"));
const latinFace=css.match(/@font-face\{[^}]*font-family:Plus Jakarta Sans;[^}]*unicode-range:u\+00[^}]*\}/i)?.[0];
const font=latinFace?.match(/\/([^/()]+\.woff2)/)?.[1]??media.find(file=>file.endsWith('.woff2')&&css.includes(file));
const server=createServer(async(req,res)=>{try{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/bundle.js'){res.setHeader('content-type','text/javascript');res.end(await readFile(resolve(output,'bundle.js')));return}
 if(['/brands/excel.svg','/brands/pdf.svg'].includes(path)){res.setHeader('content-type','image/svg+xml');res.end(await readFile(resolve(root,'public',path.slice(1))));return}
 if(path==='/style.css'){res.setHeader('content-type','text/css');res.end(css);return}
 if(path.endsWith('.woff2')){const name=path.split('/').at(-1);if(!media.includes(name))throw Error('font');res.setHeader('content-type','font/woff2');res.end(await readFile(resolve(root,'.next/static/media',name)));return}
 res.setHeader('content-type','text/html;charset=utf-8');res.end(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Informes · QA aislado</title><link rel="stylesheet" href="/style.css"><style>@font-face{font-family:Preview Jakarta;src:url(/${font});font-weight:200 800}:root{--font-jakarta:'Preview Jakarta'}body{margin:0}.preview-top{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:12px 16px;border-bottom:1px solid var(--line);background:var(--surface)}.preview-top select{min-height:44px}main{max-width:1440px;margin:auto;padding:28px 32px}@media(width<=600px){main{padding:24px 16px}}</style></head><body><header class="preview-top"><b>Fudia · Datos de prueba</b><select id="preview-local" aria-label="Local activo" onchange="window.dispatchEvent(new Event('preview-location'))"><option value="centro">Local Centro</option><option value="miraflores">Local Miraflores</option></select></header><main id="root"></main><script src="/bundle.js"></script></body></html>`);
 }catch(error){res.statusCode=404;res.end(String(error))}});
server.listen(5197,'127.0.0.1',()=>console.log('Informes QA: http://localhost:5197 (sin API ni escrituras)'));
