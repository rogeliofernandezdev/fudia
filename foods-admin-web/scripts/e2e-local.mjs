#!/usr/bin/env node
// Orquesta la suite E2E de navegador contra un stack local efímero:
// PostgreSQL desechable (Docker) → migraciones → administrador de plataforma →
// datos de prueba por API → API Go → Next dev/start → Playwright → limpieza.
//
// Nunca usa foods-backend/.env: DATABASE_URL se exporta siempre y debe apuntar a
// localhost. Los puertos 5175, 8080 y 55433 pertenecen al entorno del usuario y
// se rechazan.
//
// Variables (todas opcionales):
//   E2E_DB_PORT=55458        puerto local del contenedor PostgreSQL
//   E2E_CONTAINER=foods-e2e-db nombre del contenedor efímero
//   E2E_DATABASE_URL=...     usar una base ya levantada (CI con service container);
//                            omite Docker. Debe ser localhost.
//   E2E_API_PORT=18080       puerto del API
//   E2E_WEB_PORT=15175       puerto del admin web
//   E2E_WEB_MODE=dev|start   dev (por defecto) o build + start
//   E2E_KEEP=1               no detener procesos ni contenedor al terminar
//   Argumentos extra se pasan a `playwright test` (p. ej. --project=mobile-390).
//
// El estado de la corrida (seed, sesión y artefactos de Playwright) vive en un
// directorio temporal fuera del proyecto: dentro, la grabación de traces escribiría
// archivos durante las pruebas y el watcher de next dev reconstruiría sin parar.
import {spawn,spawnSync} from "node:child_process";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {dirname,join,resolve} from "node:path";
import {fileURLToPath} from "node:url";

const webRoot=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const backendRoot=resolve(webRoot,"../foods-backend");
const windows=process.platform==="win32";
const forbiddenPorts=new Set(["5175","8080","55433"]);

const dbPort=process.env.E2E_DB_PORT??"55458";
const apiPort=process.env.E2E_API_PORT??"18080";
const webPort=process.env.E2E_WEB_PORT??"15175";
const container=process.env.E2E_CONTAINER??"foods-e2e-db";
const webMode=process.env.E2E_WEB_MODE??"dev";
const keep=process.env.E2E_KEEP==="1";
const externalDatabase=process.env.E2E_DATABASE_URL;
const databaseUrl=externalDatabase??`postgres://postgres:test@localhost:${dbPort}/postgres?sslmode=disable`;
const apiUrl=`http://127.0.0.1:${apiPort}`;
const webUrl=`http://localhost:${webPort}`;

const children=[];
let startedContainer=false;
let workDir="";
let stateDir="";

function log(message){console.log(`[e2e] ${message}`)}
function fail(message){throw new Error(message)}

function guard(){
  for(const[name,port]of[["E2E_DB_PORT",dbPort],["E2E_API_PORT",apiPort],["E2E_WEB_PORT",webPort]]){
    if(forbiddenPorts.has(String(port)))fail(`${name}=${port} está reservado para el entorno del usuario.`);
  }
  const url=new URL(databaseUrl);
  if(!["localhost","127.0.0.1","[::1]"].includes(url.hostname))fail("La base E2E debe ser local (localhost); nunca la base del negocio.");
  if(forbiddenPorts.has(url.port))fail(`La base E2E no puede usar el puerto ${url.port}.`);
  if(container==="foods-demo-db")fail("foods-demo-db pertenece al usuario; usa otro E2E_CONTAINER.");
}

// Entorno aislado: DATABASE_URL exportada (dotenv nunca la sobrescribe), correo
// apagado y sin claves de integraciones externas.
function backendEnv(extra={}){
  return {...process.env,DATABASE_URL:databaseUrl,DATABASE_MAX_CONNS:"8",MAILING_ENABLED:"false",FUDIA_CONCIERGE_API_KEY:"",FUDIA_CONCIERGE_URL:"",PRODUCT_IMAGE_STORAGE:"local",...extra};
}

function run(command,args,options={}){
  const result=spawnSync(command,args,{stdio:options.capture?"pipe":"inherit",encoding:"utf8",shell:false,...options});
  if(result.error)fail(`${command} ${args.join(" ")}: ${result.error.message}`);
  if(result.status!==0)fail(`${command} ${args.join(" ")} terminó con código ${result.status}${options.capture?`\n${result.stdout}\n${result.stderr}`:""}`);
  return result.stdout??"";
}

function start(name,command,args,options){
  // Los hijos largos viven más que el orquestador (E2E_KEEP): nacen `detached` para
  // salir del job object de Windows (que mata al cerrarse con el padre) y, en modo
  // keep, escriben directo a la consola: sin tuberías propias del orquestador.
  const stdio=keep?["ignore","inherit","inherit"]:["ignore","pipe","pipe"];
  const child=spawn(command,args,{stdio,shell:false,...options});
  const prefix=`[${name}] `;
  const forward=stream=>chunk=>{for(const line of String(chunk).split(/\r?\n/))if(line.trim()&&process.env.E2E_VERBOSE==="1")stream.write(prefix+line+"\n")};
  const tail=[];
  const remember=chunk=>{tail.push(...String(chunk).split(/\r?\n/).filter(Boolean));tail.splice(0,Math.max(0,tail.length-40))};
  if(!keep){
    child.stdout.on("data",chunk=>{remember(chunk);forward(process.stdout)(chunk)});
    child.stderr.on("data",chunk=>{remember(chunk);forward(process.stderr)(chunk)});
  }
  children.push({name,child,tail});
  return child;
}

function stop({name,child}){
  if(child.exitCode!==null||child.killed)return;
  log(`deteniendo ${name}`);
  if(windows)spawnSync("taskkill",["/pid",String(child.pid),"/T","/F"],{stdio:"ignore"});
  else{try{process.kill(-child.pid,"SIGTERM")}catch{child.kill("SIGTERM")}}
}

async function waitFor(label,check,timeoutMs){
  const deadline=Date.now()+timeoutMs;
  while(Date.now()<deadline){
    try{if(await check())return}catch{/* sigue esperando */}
    for(const{name,child,tail}of children)if(child.exitCode!==null)fail(`${name} terminó antes de tiempo (código ${child.exitCode}).\n${tail.join("\n")}`);
    await new Promise(done=>setTimeout(done,500));
  }
  fail(`Tiempo agotado esperando ${label}.`);
}

async function startDatabase(){
  if(externalDatabase){log("usando E2E_DATABASE_URL existente");return}
  const existing=spawnSync("docker",["ps","-a","--filter",`name=^${container}$`,"--format","{{.Names}}"],{encoding:"utf8"}).stdout.trim();
  if(existing)fail(`El contenedor ${container} ya existe; elimínalo o usa otro E2E_CONTAINER.`);
  log(`iniciando PostgreSQL efímero ${container} en el puerto ${dbPort}`);
  run("docker",["run","-d","--rm","--name",container,"-e","POSTGRES_PASSWORD=test","-p",`127.0.0.1:${dbPort}:5432`,"postgres:16-alpine"],{capture:true});
  startedContainer=true;
  await waitFor("PostgreSQL",()=>spawnSync("docker",["exec",container,"pg_isready","-U","postgres","-h","127.0.0.1"]).status===0,60_000);
}

function sql(statement){
  if(externalDatabase)return run("psql",["-d",databaseUrl,"-v","ON_ERROR_STOP=1","-t","-A","-c",statement],{capture:true});
  return run("docker",["exec",container,"psql","-U","postgres","-v","ON_ERROR_STOP=1","-tAc",statement],{capture:true});
}

function migrateAndBootstrap(){
  log("aplicando migraciones");
  run("go",["run","./cmd/migrate"],{cwd:backendRoot,env:backendEnv(),capture:true});
  log("creando administrador de plataforma");
  // Sin .env en el directorio de trabajo: el binario se compila y se ejecuta fuera de foods-backend.
  const binary=join(workDir,windows?"bootstrap-admin.exe":"bootstrap-admin");
  run("go",["build","-o",binary,"./cmd/bootstrap-admin"],{cwd:backendRoot,env:backendEnv()});
  const output=run(binary,[],{cwd:workDir,env:backendEnv(),capture:true});
  const password=/temporary password: (\S+)/.exec(output)?.[1];
  if(!password)fail("bootstrap-admin no devolvió una contraseña temporal (¿la base no estaba vacía?).");
  return {email:/email: (\S+)/.exec(output)?.[1]??"admin@foods.local",password};
}

async function startApi(){
  const binary=join(workDir,windows?"foods-api.exe":"foods-api");
  log("compilando API");
  run("go",["build","-o",binary,"./cmd/api"],{cwd:backendRoot,env:backendEnv()});
  log(`iniciando API en ${apiUrl}`);
  start("api",binary,[],{cwd:workDir,env:backendEnv({HTTP_ADDR:`127.0.0.1:${apiPort}`,ALLOWED_ORIGINS:webUrl}),detached:true});
  await waitFor("API /health",async()=>(await fetch(`${apiUrl}/health`)).ok,60_000);
}

async function api(path,{method="GET",body,cookie}={}){
  const response=await fetch(`${apiUrl}${path}`,{method,headers:{"Content-Type":"application/json",...(cookie?{cookie}:{}),...(method!=="GET"?{"Idempotency-Key":crypto.randomUUID()}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  const text=await response.text();
  if(!response.ok)fail(`${method} ${path} → ${response.status}: ${text}`);
  return {data:text?JSON.parse(text):null,cookie:response.headers.get("set-cookie")?.split(";")[0]};
}

async function login(email,password){
  const {cookie}=await api("/v1/auth/login",{method:"POST",body:{email,password}});
  if(!cookie)fail(`El login de ${email} no devolvió cookie.`);
  return cookie;
}

async function seed(platformAdmin){
  log("sembrando empresa, local, productos y caja por API");
  // El alta exige un canal de WhatsApp operativo por país; activarlo por API requiere
  // verificar el proveedor real, así que se siembra igual que las pruebas de integración
  // (seedOperationalWhatsAppChannel): el canal activo lleva provider_key y routing_key,
  // porque la restricción platform_whatsapp_channels_active_configuration_check los exige.
  sql(`INSERT INTO platform_whatsapp_channels(country_code,phone_number,display_name,active,provider_key,routing_key)
       VALUES('PE','+51999000111','E2E',true,'+51999000111','+51999000111')
       ON CONFLICT(country_code) WHERE superseded_by IS NULL DO UPDATE SET
         phone_number=EXCLUDED.phone_number,provider_key=EXCLUDED.provider_key,routing_key=EXCLUDED.routing_key,
         needs_reconciliation=false,active=true,updated_at=now()`);
  const platformCookie=await login(platformAdmin.email,platformAdmin.password);
  const plans=(await api("/v1/platform/plans",{cookie:platformCookie})).data.items;
  const plan=plans.find(item=>item.active&&item.moduleKeys.includes("reservas")&&item.moduleKeys.includes("pos"));
  if(!plan)fail("No hay un plan activo con Cobros y Reservas.");
  const admin={email:"e2e.admin@foods.test",password:`E2e-${crypto.randomUUID().slice(0,12)}`,name:"Administrador E2E"};
  const onboarding=(await api("/v1/platform/organizations",{method:"POST",cookie:platformCookie,body:{
    legalName:"Restaurante E2E S.A.C.",tradeName:"Restaurante E2E",taxId:"20999999991",timezone:"America/Lima",planId:plan.id,
    billingCycle:"monthly",termsAccepted:true,country:"PE",currency:"PEN",currencyPosition:"before",taxName:"IGV",taxRate:"0.18",taxIncluded:true,
    locationName:"Local E2E",locationCode:"E2E",address:"Av. Prueba 123",adminName:admin.name,adminEmail:admin.email,adminPassword:admin.password,
  }})).data;
  const cookie=await login(admin.email,admin.password);
  // Asistencias remains a pilot; enable it only in this disposable company.
  sql(`INSERT INTO organization_modules(organization_id,module_key,active) VALUES('${onboarding.organizationId}'::uuid,'personal',true) ON CONFLICT(organization_id,module_key) DO UPDATE SET active=true`);
  const category=(await api("/v1/admin/categories",{cookie})).data.items[0];
  const products=[];
  for(const[name,price]of[["Lomo saltado E2E","40.00"],["Chicha morada E2E","8.00"]]){
    products.push((await api("/v1/admin/products",{method:"POST",cookie,body:{name,price,categoryId:category.id,active:true,productType:"prepared",serviceDestination:"kitchen"}})).data);
  }
  await api("/v1/admin/restaurant-setup",{method:"PATCH",cookie,body:{serviceMode:"mixed"}});
  await api("/v1/admin/restaurant-setup/complete",{method:"POST",cookie});
  const registers=(await api("/v1/admin/cash-registers",{cookie})).data.items;
  if(!registers.length)fail("El alta no creó la caja principal.");
  return {admin,organizationId:onboarding.organizationId,locationId:onboarding.locationId,products:products.map(({id,name,price})=>({id,name,price})),cashRegister:{id:registers[0].id,name:registers[0].name}};
}

async function startWeb(){
  const next=join(webRoot,"node_modules","next","dist","bin","next");
  const env={...process.env,FOODS_API_URL:apiUrl,NEXT_TELEMETRY_DISABLED:"1",FUDIA_CONCIERGE_URL:"",FUDIA_CONCIERGE_API_KEY:""};
  run(process.execPath,[join(webRoot,"scripts","prepare-pdfjs.mjs")],{cwd:webRoot,env});
  if(webMode==="start"){
    log("compilando admin web (next build)");
    run(process.execPath,[next,"build","--webpack"],{cwd:webRoot,env});
    start("web",process.execPath,[next,"start","--hostname","localhost","--port",webPort],{cwd:webRoot,env,detached:true});
  }else{
    log(`iniciando admin web (next dev) en ${webUrl}`);
    start("web",process.execPath,[next,"dev","--webpack","--hostname","localhost","--port",webPort],{cwd:webRoot,env,detached:true});
  }
  await waitFor("admin web /login",async()=>(await fetch(`${webUrl}/login`)).ok,240_000);
}

async function main(){
  guard();
  workDir=mkdtempSync(join(tmpdir(),"foods-e2e-"));
  stateDir=mkdtempSync(join(tmpdir(),"foods-e2e-state-"));
  await startDatabase();
  const platformAdmin=migrateAndBootstrap();
  await startApi();
  const data=await seed(platformAdmin);
  writeFileSync(join(stateDir,"seed.json"),JSON.stringify({...data,apiUrl,webUrl},null,2));
  await startWeb();
  log("ejecutando Playwright");
  const playwright=join(webRoot,"node_modules","@playwright","test","cli.js");
  // spawn asíncrono: un spawnSync bloquearía el event loop durante toda la suite y
  // las tuberías de log de api/web (que este proceso drena) llenarían su búfer y
  // congelarían a los hijos a mitad de petición.
  const status=await new Promise(resolve=>{
    const child=spawn(process.execPath,[playwright,"test","-c","tests-e2e/playwright.config.ts",...process.argv.slice(2)],{cwd:webRoot,stdio:"inherit",shell:false,env:{...process.env,E2E_BASE_URL:webUrl,E2E_API_URL:apiUrl,E2E_STATE_DIR:stateDir}});
    child.on("error",()=>resolve(1));
    child.on("close",code=>resolve(code??1));
  });
  return status;
}

let exitCode=1;
try{exitCode=await main()}
catch(error){console.error(`[e2e] ${error instanceof Error?error.message:error}`);exitCode=1}
finally{
  if(keep)log("E2E_KEEP=1: se conservan procesos y contenedor");
  else{
    for(const child of children.reverse())stop(child);
    if(startedContainer){log(`deteniendo contenedor ${container}`);spawnSync("docker",["stop",container],{stdio:"ignore"})}
    if(workDir)try{rmSync(workDir,{recursive:true,force:true})}catch{/* binario aún bloqueado en Windows */}
  }
  // El estado (seed, sesión y artefactos) se conserva solo si hay que investigarlo:
  // con E2E_KEEP o cuando Playwright reportó fallas; en éxito se borra.
  if(stateDir){
    if(keep||exitCode!==0)log(`estado y resultados E2E en ${stateDir}`);
    else try{rmSync(stateDir,{recursive:true,force:true})}catch{}
  }
}
process.exit(exitCode);
