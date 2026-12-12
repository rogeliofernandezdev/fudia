// Real checkout components with isolated HTTP data; no restaurant API or writes.
import {build} from 'esbuild';
import {readFileSync,readdirSync,mkdirSync} from 'node:fs';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const root=process.cwd(),out=resolve(root,'.cache/itemized-payments');mkdirSync(out,{recursive:true});
const bundle=await build({bundle:true,write:false,outfile:'preview.js',platform:'browser',jsx:'automatic',alias:{'@':resolve(root,'src')},define:{'process.env.NODE_ENV':'"production"','process.env':'{}'},stdin:{loader:'tsx',resolveDir:root,contents:`
import React from 'react';import {createRoot} from 'react-dom/client';
import './src/modules/operations/pos/presentation/pos.css';
import {QueryClient,QueryClientProvider,useQuery,useMutation,useQueryClient} from '@tanstack/react-query';
import {PaymentForm} from './src/modules/operations/pos/presentation/pos-dialogs';
import {createPayment} from './src/modules/operations/pos/infrastructure/pos-api';
import {Dialog} from './src/design-system/dialog';
import {ModalHeader,EmptyState,ErrorState,Skeleton} from '@/design-system';
const get=path=>fetch('/api/admin/'+path).then(r=>r.json());
function Preview(){
 const client=useQueryClient();
 const detail=useQuery({queryKey:['detail'],queryFn:()=>get('pos/orders/order')});
 const methods=useQuery({queryKey:['methods'],queryFn:()=>get('payment-methods/operational?usage=sales')});
 const access=useQuery({queryKey:['access'],queryFn:()=>get('pos/access')});
 const fiscal=useQuery({queryKey:['fiscal'],queryFn:()=>get('einvoicing/checkout-options')});
 const payment=useMutation({mutationFn:draft=>createPayment('order',draft,'preview-'+(detail.data?.payments.length??0)),onSuccess:()=>client.invalidateQueries({queryKey:['detail']})});
 const data=detail.data;
 if(!data||!methods.data||!access.data||!fiscal.data)return <Skeleton/>;
 return <div className='modal-backdrop'><Dialog className='crud-modal pos-payment-modal pos-checkout-modal' role='dialog' aria-modal='true' aria-label='Cobrar mesa' onResponseClose={()=>{}}>
  <ModalHeader title='Mesa 2' titleId='qa-payment-title' onClose={()=>{}}/>
  {Number(data.remainingAmount)<=0?<EmptyState title='Cuenta pagada' text='Todos los productos fueron pagados.'/>
  :<PaymentForm key={data.payments.length} order={{...data.order,paidAmount:data.paidAmount,remainingAmount:data.remainingAmount,paymentStatus:data.paymentStatus}} methods={methods.data.items} shiftName={access.data.shift.cashRegisterName} busy={payment.isPending} currency={{symbol:'S/',position:'before'}} formatMoney={value=>'S/ '+value.toFixed(2)} close={()=>{}} save={draft=>payment.mutate(draft)} payableItems={data.payableItems} hasItemPayments={data.hasItemPayments} fiscalOptions={fiscal.data}/>}
  {payment.isError&&<ErrorState title='No se pudo registrar el cobro' text={payment.error.message}/>}
 </Dialog></div>
}
const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity,refetchOnWindowFocus:false}}});
createRoot(document.getElementById('root')).render(<QueryClientProvider client={client}><Preview/></QueryClientProvider>);
`},plugins:[{name:'checkout-context',setup(b){
 b.onResolve({filter:/^@\/design-system$/},()=>({path:'design',namespace:'qa'}));
 b.onResolve({filter:/^@\/modules\/einvoicing$/},()=>({path:'fiscal',namespace:'qa'}));
 b.onResolve({filter:/^@\/providers(?:\/.*)?$/},()=>({path:'providers',namespace:'qa'}));
 b.onResolve({filter:/^next\/link$/},()=>({path:'link',namespace:'qa'}));
 b.onLoad({filter:/.*/,namespace:'qa'},({path})=>({loader:'tsx',resolveDir:root,contents:path==='design'?['page-header','form-field','form-section','form-controls','icons','icon-tile','modal','states','skeleton','tabs'].map(name=>`export * from './src/design-system/${name}'`).join(';'):path==='fiscal'?`export * from './src/modules/einvoicing/domain/fiscal';export * from './src/modules/einvoicing/presentation/checkout-fiscal-section';`:path==='providers'?`export const useSession=()=>({user:{id:'cashier'},organization:{id:'company'},location:{id:'location',country:'PE',timezone:'America/Lima'}});`:`import React from 'react';export default function Link({children,...props}){return <a {...props}>{children}</a>}`}));
 }}]});
const script=bundle.outputFiles.find(file=>file.path.endsWith('.js')).text;
const css=readdirSync(resolve(root,'.next/static/css')).filter(name=>name.endsWith('.css')).map(name=>readFileSync(resolve(root,'.next/static/css',name),'utf8')).join('\n')+'\n'+bundle.outputFiles.find(file=>file.path.endsWith('.css')).text;
let payments=[],calls=[];
const products=[{orderItemId:'rice',name:'Arroz con pollo',qty:'1.00',unitPrice:'20.00'},{orderItemId:'drink',name:'Chicha morada',qty:'1.00',unitPrice:'5.00'},{orderItemId:'chaufa',name:'Arroz chaufa',qty:'1.00',unitPrice:'22.00'},{orderItemId:'soda',name:'Inka Cola',qty:'1.00',unitPrice:'4.00'}];
const detail=()=>{const total=products.reduce((sum,item)=>sum+Number(item.qty)*Number(item.unitPrice),0),paid=payments.reduce((sum,p)=>sum+Number(p.amount),0);return {order:{id:'order',code:'PED-0042',channel:'salon',status:'entregado',customerName:'',tableName:'Mesa 2',total:total.toFixed(2),createdAt:'2026-12-07T15:00:00Z'},paidAmount:paid.toFixed(2),remainingAmount:(total-paid).toFixed(2),paymentStatus:paid>=total?'paid':paid>0?'partial':'pending',payments,hasItemPayments:payments.length>0,payableItems:products.map(item=>({...item,remainingQty:(Number(item.qty)-payments.flatMap(p=>p.items).filter(p=>p.orderItemId===item.orderItemId).reduce((sum,p)=>sum+Number(p.qty),0)).toFixed(2)}))}};
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(url.pathname.startsWith('/api/admin/')){
  calls.push({method:req.method,path:url.pathname});res.setHeader('content-type','application/json');
  if(url.pathname==='/api/admin/pos/orders/order'){res.end(JSON.stringify(detail()));return;}
  if(url.pathname==='/api/admin/pos/access'){res.end(JSON.stringify({shift:{id:'shift',cashRegisterName:'Caja principal'}}));return;}
  if(url.pathname==='/api/admin/payment-methods/operational'){res.end(JSON.stringify({items:[{code:'cash',name:'Efectivo',affectsCash:true},{code:'card',name:'Tarjeta',affectsCash:false}]}));return;}
  if(url.pathname==='/api/admin/einvoicing/checkout-options'){res.end(JSON.stringify({enabled:true,defaultDocument:'none',documentTypes:[{value:'none',label:'Sin comprobante'},{value:'receipt',label:'Boleta'},{value:'invoice',label:'Factura'}],customerDocumentTypes:[{value:'DNI',label:'DNI',pattern:'^[0-9]{8}$'},{value:'RUC',label:'RUC',pattern:'^[0-9]{11}$'}],identityThreshold:'700.00',invoiceCustomerDocumentType:'RUC',currency:'PEN'}));return;}
  if(url.pathname==='/api/admin/payments'){
   let raw='';for await(const part of req)raw+=part;const input=JSON.parse(raw);calls.at(-1).body=input;
   const choices=input.items??detail().payableItems.filter(item=>Number(item.remainingQty)>0).map(item=>({orderItemId:item.orderItemId,qty:item.remainingQty}));
   const items=choices.map(pick=>{const item=products.find(row=>row.orderItemId===pick.orderItemId);return {...pick,name:item.name,unitPrice:item.unitPrice,lineTotal:(Number(pick.qty)*Number(item.unitPrice)).toFixed(2)}});
   const total=items.reduce((sum,item)=>sum+Number(item.lineTotal),0);assert.equal(total,input.amount);
   const payment={id:'payment-'+(payments.length+1),amount:total.toFixed(2),netAmount:total.toFixed(2),items,fiscalDocument:input.fiscal?.documentType==='receipt'?{id:'receipt-'+(payments.length+1),documentType:'receipt',number:'B001-'+(payments.length+1),status:'ACCEPTED',label:'Boleta'}:undefined};payments.push(payment);res.statusCode=201;res.end(JSON.stringify(payment));return;
  }
  res.statusCode=404;res.end('{}');return;
 }
 if(url.pathname==='/preview.js'){res.setHeader('content-type','text/javascript');res.end(script);return;}
 if(url.pathname.endsWith('.woff2')){res.setHeader('content-type','font/woff2');res.end(readFileSync(resolve(root,'.next/static/media',url.pathname.split('/').at(-1))));return;}
 res.setHeader('content-type','text/html; charset=utf-8');res.end(`<!doctype html><html lang='es'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><style>${css}:root{--font-inter:Inter;--font-jakarta:Plus Jakarta Sans}</style></head><body><div id='root'></div><script src='/preview.js'></script></body></html>`);
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const require=createRequire(import.meta.url),{chromium}=require(process.env.FOODS_PLAYWRIGHT_PATH||'@playwright/test');let browser;
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
 for(const width of [1440,390]){
  payments=[];calls=[];products[0].qty='1.00';
  const context=await browser.newContext({viewport:{width,height:844},reducedMotion:'reduce'}),page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));await page.goto(`http://127.0.0.1:${server.address().port}`);
  const scope=page.getByRole('combobox',{name:/Qué desea pagar/});await scope.waitFor().catch(async error=>{console.log(JSON.stringify({width,errors,calls,body:await page.locator('body').innerText()}));await page.screenshot({path:resolve(out,'failure-'+width+'.png'),fullPage:true});throw error});assert.equal(calls.length,4);
  assert.equal(await scope.inputValue(),'balance');assert.match(await page.locator('.pos-checkout-due strong').innerText(),/51\.00/);
  await scope.selectOption('items');assert.equal(await page.getByRole('button',{name:'Cobrar',exact:true}).isDisabled(),true);
  await page.getByRole('checkbox',{name:/Arroz con pollo/}).check();await page.getByRole('checkbox',{name:/Chicha morada/}).check();
  assert.match(await page.locator('.pos-checkout-due strong').innerText(),/25\.00/);assert.equal(calls.length,4,'selecting products issued a request');if(width===390){assert.ok(await page.locator('.pos-item-balance').isVisible());assert.match(await page.locator('.pos-item-balance').innerText(),/26\.00/);}
  const fixed=page.getByRole('group',{name:'Cantidad a pagar de Arroz con pollo',exact:true});assert.equal(await fixed.locator('output').innerText(),'1');assert.equal(await fixed.getByRole('button',{name:/Disminuir/}).isDisabled(),true);assert.equal(await fixed.getByRole('button',{name:/Aumentar/}).isDisabled(),true);
  assert.equal(await page.getByText('Revisa las cantidades: no pueden superar lo pendiente.',{exact:true}).count(),0);
  assert.equal(await page.getByText('Selecciona los productos y las cantidades que paga esta persona.',{exact:true}).count(),0);
  await page.locator('.pos-method').filter({hasText:'Tarjeta'}).click();await page.getByRole('tab',{name:'Boleta',exact:true}).click();
  await page.locator('.modal-body').evaluate(el=>el.scrollTop=0);await page.locator('.pos-checkout-main').evaluate(el=>el.scrollTop=0);
  await page.screenshot({path:resolve(out,'checkout-'+width+'.png'),fullPage:true});
  const metrics=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,quantityHeight:document.querySelector('.pos-item-quantity').getBoundingClientRect().height,aligned:[...document.querySelectorAll('.pos-item-choice')].every(row=>{const check=row.querySelector('.pos-item-checkbox').getBoundingClientRect(),qty=row.querySelector('.pos-item-quantity').getBoundingClientRect();return Math.abs(check.y+check.height/2-qty.y-qty.height/2)<1})}));
  assert.equal(metrics.overflow,false);assert.ok(metrics.quantityHeight>=44);assert.equal(metrics.aligned,true);
  await page.getByRole('button',{name:'Cobrar',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.pos-checkout-due strong')?.textContent?.includes('26.00'));
  assert.equal(payments.length,1);assert.equal(payments[0].items.length,2);assert.equal(payments[0].fiscalDocument.number,'B001-1');
  const firstRequest=calls.find(call=>call.method==='POST');assert.equal(firstRequest.body.items.length,2);assert.equal(firstRequest.body.amount,25);
  await scope.selectOption('items');assert.equal(await page.getByRole('checkbox',{name:/Arroz con pollo/}).isDisabled(),true);assert.equal(await page.getByRole('checkbox',{name:/Chicha morada/}).isDisabled(),true);
  await page.screenshot({path:resolve(out,'remaining-'+width+'.png'),fullPage:true});
  await scope.selectOption('balance');await page.locator('.pos-method').filter({hasText:'Tarjeta'}).click();await page.getByRole('tab',{name:'Boleta',exact:true}).click();
  await page.getByRole('button',{name:'Cobrar',exact:true}).click();await page.getByText('Cuenta pagada',{exact:true}).waitFor();
  assert.equal(payments.length,2);assert.equal(payments[1].amount,'26.00');assert.deepEqual(payments[1].items.map(item=>item.name),['Arroz chaufa','Inka Cola']);assert.equal(payments[1].fiscalDocument.number,'B001-2');
  assert.equal(calls.filter(call=>call.method==='POST').length,2);assert.equal(calls.filter(call=>call.path==='/api/admin/pos/orders/order').length,3);
  assert.deepEqual(errors,[]);console.log(JSON.stringify({width,...metrics,initialReads:4,selectionReads:0,charges:2,detailReads:3,documents:['B001-1','B001-2']}));
  // With two identical units, start with both, then leave one for the next person.
  payments=[];calls=[];products[0].qty='2.00';await page.reload();await scope.waitFor();await scope.selectOption('items');
  const counter=page.getByRole('group',{name:'Cantidad a pagar de Arroz con pollo',exact:true});
  assert.equal(await counter.getByRole('button',{name:/Aumentar/}).isDisabled(),true);
  await page.getByRole('checkbox',{name:/Arroz con pollo/}).check();
  assert.equal(await counter.locator('output').innerText(),'2');assert.equal(await counter.getByRole('button',{name:/Aumentar/}).isDisabled(),true);
  await counter.getByRole('button',{name:/Disminuir/}).click();assert.equal(await counter.locator('output').innerText(),'1');assert.equal(await counter.getByRole('button',{name:/Disminuir/}).isDisabled(),true);
  await counter.getByRole('button',{name:/Aumentar/}).click();assert.equal(await counter.locator('output').innerText(),'2');assert.equal(await counter.getByRole('button',{name:/Aumentar/}).isDisabled(),true);
  await counter.getByRole('button',{name:/Disminuir/}).click();assert.equal(await counter.locator('output').innerText(),'1');assert.equal(calls.length,4);
  await page.locator('.modal-body').evaluate(el=>el.scrollTop=0);await page.locator('.pos-checkout-main').evaluate(el=>el.scrollTop=0);
  await page.screenshot({path:resolve(out,'multiple-'+width+'.png'),fullPage:true});
  await page.locator('.pos-method').filter({hasText:'Tarjeta'}).click();await page.getByRole('button',{name:'Cobrar',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.pos-checkout-due strong')?.textContent?.includes('51.00'));await scope.selectOption('items');
  const remaining=page.getByRole('group',{name:'Cantidad a pagar de Arroz con pollo',exact:true});assert.equal(await remaining.locator('output').innerText(),'1');assert.equal(await remaining.getByRole('button',{name:/Disminuir/}).isDisabled(),true);assert.equal(await remaining.getByRole('button',{name:/Aumentar/}).isDisabled(),true);
  assert.equal(payments.length,1);assert.equal(payments[0].items[0].qty,'1');assert.deepEqual(errors,[]);
  console.log(JSON.stringify({width,singleUnitLocked:true,multipleMin:1,multipleMax:2,remainingUnitLocked:true}));await context.close();
 }
}finally{await browser?.close();await new Promise(done=>server.close(done));}
