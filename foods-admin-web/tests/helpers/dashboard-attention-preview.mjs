// Production dashboard component and live-query behavior with isolated HTTP data.
// Run from foods-admin-web: node tests/helpers/dashboard-attention-preview.mjs
import {build} from "esbuild";
import {readFile,readdir,mkdir} from "node:fs/promises";
import {createServer} from "node:http";
import {resolve} from "node:path";

const root=process.cwd(),output=resolve(root,".cache/dashboard-attention-preview");
await mkdir(output,{recursive:true});
await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import {QueryClient,QueryClientProvider} from '@tanstack/react-query';import {AttentionOrders} from './src/modules/dashboard/presentation/dashboard-orders';import {LiveUpdates} from './src/shared/live/live-updates';import {liveRefetchInterval} from './src/shared/live/live-state';const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:20000,refetchInterval:liveRefetchInterval}}});createRoot(document.getElementById('root')).render(<QueryClientProvider client={client}><LiveUpdates/><AttentionOrders/></QueryClientProvider>);`,resolveDir:root,loader:"jsx"},bundle:true,outfile:resolve(output,"bundle.js"),platform:"browser",jsx:"automatic",alias:{"@":resolve(root,"src")},define:{"process.env.NODE_ENV":'"development"'},plugins:[{name:"preview-context",setup(builder){
 builder.onResolve({filter:/^@\/providers(?:\/.*)?$/},()=>({path:"providers",namespace:"attention-preview"}));
 builder.onResolve({filter:/^next\/link$/},()=>({path:"link",namespace:"attention-preview"}));
 builder.onLoad({filter:/.*/,namespace:"attention-preview"},({path})=>({contents:path==="link"?`import React from 'react';export default function Link({children,prefetch,...props}){return <a {...props}>{children}</a>}`:`export const useMoney=()=>value=>'S/ '+Number(value).toFixed(2);export const useSession=()=>({organization:{id:'preview-company'},location:{id:'preview-location'}});`,loader:"jsx",resolveDir:root}));
}}],logLevel:"warning"});
const compiled=(await Promise.all((await readdir(resolve(root,".next/static/css"))).filter(file=>file.endsWith(".css")).map(file=>readFile(resolve(root,".next/static/css",file),"utf8")))).join("\n").replaceAll(".dash-",".dash-previous-");
const css=compiled+"\n"+await readFile(resolve(root,"src/modules/dashboard/presentation/dashboard.css"),"utf8");
const streams=new Set();let revision=0;
const fixtures=()=>{
 const now=Date.now();const iso=minutes=>new Date(now-minutes*60000).toISOString();
 const labels=["Preparación atrasada","Preparación atrasada","Por despachar","Por entregar","Por confirmar","Por preparar"];
 const items=labels.map((label,index)=>({id:`preview-${index}`,code:`PED-${1050-index}`,channel:["salon","recojo","delivery","salon","recojo","delivery"][index],status:["preparando","preparando","listo","listo","nuevo","confirmado"][index],tableName:index===0?"04":index===3?"Mesa 12":"",customerName:["","Ana Torres","Carlos Rojas","","María García","Luis Pérez"][index],total:String([86,34.5,52,120,28,46][index]),createdAt:iso(140-index*15),attention:{reason:["overdue","overdue","ready","ready","new","preparation"][index],label,since:iso(30-index*4)}}));
 if(revision)items.splice(0,1,{...items[0],code:"PED-1060",customerName:"Pedido siguiente",tableName:"",attention:{...items[0].attention,label:"Preparación atrasada"}});
 return {items,total:14,channelOptions:[{value:"salon",label:"Salón"},{value:"recojo",label:"Recojo en local"},{value:"delivery",label:"Delivery"}]};
};
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,"http://localhost");
 if(url.pathname==="/api/admin/events"){
  res.writeHead(200,{"content-type":"text/event-stream","cache-control":"no-cache",connection:"keep-alive"});res.write("event: ready\ndata: {}\n\n");streams.add(res);req.on("close",()=>streams.delete(res));return;
 }
 if(url.pathname==="/qa/change"){
  revision++;for(const stream of streams)for(let index=0;index<6;index++)stream.write('event: change\ndata: {"topics":["orders","kitchen"]}\n\n');res.end("ok");return;
 }
 if(url.pathname==="/api/admin/orders"){
  const mode=req.headers["x-preview-mode"]??"data";
  if(mode==="loading")return;
  res.setHeader("content-type","application/json");
  if(mode==="error"){res.statusCode=503;res.end(JSON.stringify({message:"No pudimos conectar con el servidor."}));return;}
  const body=fixtures();if(mode==="empty"){body.items=[];body.total=0;}if(mode==="short"){body.items=body.items.slice(0,3);body.total=3;}res.end(JSON.stringify(body));return;
 }
 if(url.pathname==="/bundle.js"){res.setHeader("content-type","text/javascript");res.end(await readFile(resolve(output,"bundle.js")));return;}
 if(url.pathname==="/style.css"){res.setHeader("content-type","text/css");res.end(css);return;}
 if(url.pathname.endsWith(".woff2")){res.setHeader("content-type","font/woff2");res.end(await readFile(resolve(root,".next/static/media",url.pathname.split("/").at(-1))));return;}
 res.setHeader("content-type","text/html; charset=utf-8");res.end(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pedidos por atender · QA</title><link rel="stylesheet" href="/style.css"><style>body{margin:0;background:var(--cloud-50)}main{max-width:1000px;margin:40px auto;padding:16px}.qa-note{font-size:12px;color:var(--ink-500)}@media(width<=600px){main{margin:12px auto}}</style></head><body><main><p class="qa-note">Datos de prueba · Componente real del dashboard</p><div id="root"></div></main><script src="/bundle.js"></script></body></html>`);
});
const heartbeat=setInterval(()=>{for(const stream of streams)stream.write("event: ping\ndata: {}\n\n")},15000);
server.on("close",()=>clearInterval(heartbeat));
const port=Number(process.env.ATTENTION_PREVIEW_PORT??5199);
server.listen(port,"127.0.0.1",()=>console.log(`Dashboard attention QA: http://127.0.0.1:${port}`));
