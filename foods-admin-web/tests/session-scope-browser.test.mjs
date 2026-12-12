import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
import {createServer} from "node:http";
import {chromium,expect} from "@playwright/test";
import {resolve} from "node:path";
import {readFileSync,readdirSync} from "node:fs";

// Real Providers, SessionProvider, ContextSwitcher and AdminShell; the HTTP
// identity/data and transport are synthetic. API isolation is tested in SQL.
test("cambiar empresa/local y cerrar sesión limpia datos y suscripciones en dos pestañas",{skip:process.env.FUDIA_SESSION_SCOPE_BROWSER!=="1",timeout:120000},async()=>{
 const root=process.cwd();
 const bundle=await build({stdin:{resolveDir:root,loader:'tsx',contents:`
import React from 'react';import {createRoot} from 'react-dom/client';import {useQuery,useQueryClient} from '@tanstack/react-query';
import {Providers} from './src/providers/providers';import {SessionProvider,useSession} from './src/providers/session-context';
import {AdminShell} from './src/shell/admin-shell';import {LiveUpdates} from './src/shared/live/live-updates';
import {apiFetch} from './src/shared/api/client';import {liveSources} from './src/shared/live/live-responses';
const root=createRoot(document.getElementById('root'));window.scopeSinks=new Set();
function Data(){const client=useQueryClient(),session=useSession();const query=useQuery({queryKey:['scope-customers'],queryFn:()=>apiFetch('customers'),enabled:Boolean(session.location),meta:{live:['customers']}});window.scopeFixture={root,client,stats:()=>({sourceCount:liveSources().length,sourceUIDs:liveSources().map(source=>source.uid),queries:client.getQueryCache().getAll().length,sinks:window.scopeSinks.size})};return <p data-testid="scope-data">{query.data?.items?.[0]?.displayName}</p>}
window.addEventListener('pagehide',()=>{if(window.scopeFixture)navigator.sendBeacon('/fixture-cleanup',JSON.stringify(window.scopeFixture.stats()))});
root.render(<Providers><SessionProvider><LiveUpdates/><AdminShell><Data/></AdminShell></SessionProvider></Providers>);
`},bundle:true,platform:'browser',format:'iife',write:false,outdir:resolve(root,'.cache/session-scope'),jsx:'automatic',alias:{'@':resolve(root,'src')},define:{'process.env':'{}','process.env.NODE_ENV':'"development"'},plugins:[{name:'scope-boundaries',setup(b){
 const modules={
  design:['page-header','icons','skeleton','states','form-controls','form-field','dialog','form-section','modal','tooltip'].map(name=>`export * from './src/design-system/${name}'`).join(';')+';export const FullScreenLoader=()=>null;',
  payments:`export const PayCollectionProvider=({children})=>children;`,
  identity:`export const useCurrentProfile=()=>({data:{roleNames:[]},isLoading:false,isError:false});`,
  notices:`export const NotificationBell=()=>null;`,
  context:`export {ContextSwitcher} from './src/modules/context/presentation/context-switcher';`,
  feedback:`export const useFeedback=()=>({notify:()=>{}});`,
  navigation:`const go=url=>{window.scopeFixture?.root.unmount();window.location.assign(url)};const router={replace:go,push:go};export const useRouter=()=>router;export const usePathname=()=>location.pathname;`,
  link:`import React from 'react';export default function Link({children,...props}){return <a {...props}>{children}</a>}`,
  search:`export const NavigationSearch=()=>null;`,
  tooltip:`export const TooltipLayer=()=>null;`,numbers:`export const NumberInputBehavior=()=>null;`,
  channel:`import {liveSources,setLiveResponseConnection} from './src/shared/live/live-responses';export const openLiveChannel=(_url,options)=>{window.scopeSinks.add(options);for(const source of liveSources())setLiveResponseConnection(source.uid,true);queueMicrotask(()=>{if(window.scopeSinks.has(options))options.onConnected(true)});return()=>window.scopeSinks.delete(options)};`,
 };
 const mappings=[[/^@\/design-system$/,'design'],[/^@\/modules\/payment-devices$/,'payments'],[/^@\/modules\/identity$/,'identity'],[/^@\/modules\/notifications$/,'notices'],[/^@\/modules\/context$/,'context'],[/^@\/providers\/feedback-provider$/,'feedback'],[/^next\/navigation$/,'navigation'],[/^next\/link$/,'link'],[/navigation-search$/,'search'],[/tooltip-layer$/,'tooltip'],[/number-input-behavior$/,'numbers'],[/live-channel$/,'channel']];
 for(const [filter,path]of mappings)b.onResolve({filter},()=>({path,namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({loader:'tsx',resolveDir:root,contents:modules[path]}));
 }}]});
 const script=bundle.outputFiles.find(file=>file.path.endsWith('.js')).text;
 const css=readdirSync(resolve(root,'.next/static/css')).filter(file=>file.endsWith('.css')).map(file=>readFileSync(resolve(root,'.next/static/css',file),'utf8')).join('\n')+(bundle.outputFiles.find(file=>file.path.endsWith('.css'))?.text??'');
 const orgs=[{id:'a',name:'Empresa A',active:true},{id:'b',name:'Empresa B',active:true}];
 let organization='a',location='a1',authenticated=true,version=0;const cleanup=[],requests=[];
 const uid=()=>location==='a1'?'a'.repeat(64):location==='b1'?'b'.repeat(64):'c'.repeat(64);
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/fixture.js'){res.setHeader('Content-Type','text/javascript');res.end(script);return}
  if(path==='/fixture-cleanup'){let raw='';for await(const part of req)raw+=part;cleanup.push(JSON.parse(raw));res.writeHead(204);res.end();return}
  if(path.startsWith('/api/')){
   requests.push({method:req.method,path});res.setHeader('Content-Type','application/json');
   if(path==='/api/session'&&req.method==='DELETE'){authenticated=false;res.writeHead(204);res.end();return}
   if(!authenticated){res.writeHead(401);res.end('{}');return}
   let data;
   const context=()=>({user:{id:'operator',name:'Operador',platformAdmin:true},organization:{id:organization,name:'Empresa '+organization.toUpperCase()},location:{id:location,name:'Local '+location.toUpperCase(),country:'PE',timezone:'America/Lima'},modules:{},menuAccess:['*'],permissions:['*'],setupRequired:false});
   if(path==='/api/admin/switch-context'){let raw='';for await(const part of req)raw+=part;const input=JSON.parse(raw);organization=input.organizationId;location=input.locationId;data=context()}
   if(path==='/api/admin/context')data=context();
   if(path==='/api/admin/organizations')data={items:orgs};
   const options=path.match(/^\/api\/admin\/organizations\/([ab])\/locations$/);
   if(options)data={items:[1,2].map(n=>({id:options[1]+n,name:'Local '+options[1].toUpperCase()+n,active:true}))};
   if(path==='/api/admin/customers')data={items:[{id:'synthetic',displayName:'Datos '+organization.toUpperCase()+'/'+location.toUpperCase()}]};
   if(data!==undefined){
    if(req.headers['x-fudia-live']==='1'){res.setHeader('X-Fudia-Live-UID',uid());res.setHeader('X-Fudia-Live-Source',path.endsWith('context')?'11111111-0000-4000-8000-000000000000':'22222222-0000-4000-8000-000000000000');res.setHeader('X-Fudia-Live-Version',String(++version))}
    res.end(JSON.stringify(data));return;
   }
   res.writeHead(404);res.end('{}');return;
  }
  res.setHeader('Content-Type','text/html');res.end(path==='/login'?'<p>Acceso de prueba</p>':`<style>${css}</style><div id="root"></div><script src="/fixture.js"></script>`);
 });
 await new Promise(done=>server.listen(0,'127.0.0.1',done));let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
  const context=await browser.newContext(),pages=[await context.newPage(),await context.newPage()],errors=[];
  for(const page of pages){page.on('pageerror',error=>errors.push(error.message));await page.goto(`http://127.0.0.1:${server.address().port}/customers`);await expect(page.getByTestId('scope-data')).toHaveText('Datos A/A1')}
  const change=async(org,local)=>{
   await pages[0].getByRole('button',{name:/Cambiar empresa y local/}).click();
   if(org)await pages[0].getByRole('combobox',{name:'Empresa',exact:true}).selectOption(org);
   await pages[0].getByRole('combobox',{name:'Local',exact:true}).selectOption(local);
   await pages[0].getByRole('button',{name:'Aplicar',exact:true}).click();
   for(const page of pages){await expect(page.getByTestId('scope-data')).toHaveText('Datos B/'+local.toUpperCase());const stats=await page.evaluate(()=>window.scopeFixture.stats());assert.equal(stats.sinks,1);assert.ok(stats.sourceUIDs.every(value=>value===(local==='b1'?'b':'c').repeat(64)))}
  };
  await change('b','b1');await change(null,'b2');
  await pages[0].getByRole('button',{name:'Abrir opciones de Operador',exact:true}).click();
  await pages[0].getByRole('menuitem',{name:'Cerrar sesión',exact:true}).click();
  for(const page of pages)await expect(page.getByText('Acceso de prueba')).toBeVisible();
  await new Promise(done=>setTimeout(done,100));
  assert.equal(requests.filter(req=>req.method==='DELETE'&&req.path==='/api/session').length,1,'un cierre, sin cascada de 401');
  assert.ok(cleanup.some(record=>record.sourceCount===0&&record.queries===0&&record.sinks===0),'el cierre real desmonta y limpia las dos cachés y el canal');
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({tabs:2,tenantChanges:1,locationChanges:1,logoutRequests:1,staleScopes:0,cleanupObserved:true}));
 }finally{await browser?.close();await new Promise(done=>server.close(done))}
});
