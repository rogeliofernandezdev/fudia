import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const read=file=>readFileSync(new URL(`../${file}`,import.meta.url),"utf8");
function compile(file,imports={}){
 const exports={};
 vm.runInNewContext(ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports,require:name=>imports[name]});
 return exports;
}
const routes=compile("src/shared/routing/page-routes.ts");
const navigation=compile("src/shell/navigation.ts",{"@/shared/routing/page-routes":routes});
const context={user:{platformAdmin:false},modules:{reportes:true,pos:true,pedidos:true,cocina:true,mesas:true,caja:true,productos:true,combos:true,clientes:true,locales:true,fiscal:true,usuarios:true,whatsapp_bot:true},menuAccess:["*"],permissions:["*"]};
const impulso={...context,modules:{...context.modules,reservas:true,recetas:true,inventario:true,kardex:true,compras:true,costos:true,facturacion:true}};
const keys=ctx=>navigation.visibleNavigation(ctx).flatMap(group=>group.items.map(item=>item.module));

test("inicio y Dashboard no habilitado llevan al primer acceso efectivo del cajero",()=>{
 const cashier={...context,menuAccess:["caja"],permissions:["cash.read","cash.manage"]};
 assert.equal(navigation.firstAccessibleRoute(cashier),"/cash");
 for(const path of ["/","/dashboard"])assert.equal(navigation.accessibleLandingRedirect(path,cashier),"/cash");
 const pos={...cashier,menuAccess:["caja","pos"],permissions:[...cashier.permissions,"orders.read"]};
 assert.equal(navigation.accessibleLandingRedirect("/dashboard",pos),"/pos");
 assert.equal(navigation.accessibleLandingRedirect("/pos",pos),null);
 assert.equal(navigation.accessibleLandingRedirect("/settings/users",pos),null);
});

test("el inicio respeta revocación de permisos, módulos y colaboradores temporales",()=>{
 const cashier={...context,menuAccess:["pos","caja"],permissions:["orders.read","cash.read"]};
 assert.equal(navigation.accessibleLandingRedirect("/",{...cashier,modules:{...context.modules,pos:false}}),"/cash");
 assert.equal(navigation.accessibleLandingRedirect("/",{...cashier,permissions:["cash.read"]}),"/cash");
 assert.equal(navigation.accessibleLandingRedirect("/dashboard",{...cashier,permissions:[]}),"/no-access");
 assert.equal(navigation.accessibleLandingRedirect("/",{...context,menuAccess:[],permissions:[],cashCollection:true}),"/pos");
});

test("Dashboard se conserva para quien tiene acceso y sin opciones no hay bucles",()=>{
 assert.equal(navigation.accessibleLandingRedirect("/",context),"/dashboard");
 assert.equal(navigation.accessibleLandingRedirect("/dashboard",context),null);
 const none={...context,menuAccess:[],permissions:[]};
 assert.equal(navigation.accessibleLandingRedirect("/",none),"/no-access");
 assert.equal(navigation.accessibleLandingRedirect("/no-access",none),null);
 assert.equal(navigation.accessibleLandingRedirect("/dashboard",{...none,user:{platformAdmin:true},modules:{}}),null);
});

test("el administrador entra al Dashboard aunque la configuración siga pendiente; los demás roles a su opción activa",()=>{
 assert.equal(navigation.firstAccessibleRoute({...context,setupRequired:true}),"/dashboard");
 assert.equal(navigation.firstAccessibleRoute({...context,user:{platformAdmin:true},modules:{}}),"/dashboard");
 const waiter={...context,menuAccess:["pedidos"],permissions:["orders.read","orders.manage","organizations.manage"],setupRequired:true};
 assert.equal(navigation.firstAccessibleRoute(waiter),"/orders");
 const kitchen={...context,menuAccess:["cocina"],permissions:["orders.read"]};
 assert.equal(navigation.firstAccessibleRoute(kitchen),"/kitchen");
 assert.equal(navigation.navigationGroups.flatMap(group=>group.items).some(item=>item.name==="Puesta en marcha"),false);
});

test("Emprende presenta venta y atención sin abastecimiento ni control",()=>{
 const modules=keys(context);
 for(const key of ["productos","combos"])assert.ok(modules.includes(key),key);
 assert.equal(modules.includes("whatsapp_bot"),false,"Fudia Concierge es un módulo del plan, no una pantalla");
 for(const key of ["inventario","compras","kardex","recetas","reservas","costos","facturacion"])assert.equal(modules.includes(key),false,key);
 assert.ok(navigation.visibleNavigation(context).every(group=>group.items.length>0));
});

test("Impulso suma abastecimiento, recetas, reservas y facturación a todo Emprende",()=>{
 const base=keys(context),modules=keys(impulso);
 for(const key of base)assert.ok(modules.includes(key),key);
 for(const key of ["inventario","compras","kardex","recetas","reservas","facturacion"])assert.ok(modules.includes(key),key);
 assert.equal(modules.includes("costos"),false,"Costos y gastos es la pestaña «Gastos» de Caja, no una opción del menú");
});

test("Inventario y Compras de Impulso conservan acceso y acciones propios del rol",()=>{
 for(const [module,permission] of [["inventario","inventory.read"],["compras","purchases.read"]]){
  const item=navigation.navigationGroups.flatMap(group=>group.items).find(item=>item.module===module);
  assert.equal(navigation.canOpenNavigationItem(item,{...impulso,menuAccess:[module],permissions:[permission]}),true);
  assert.equal(navigation.canOpenNavigationItem(item,{...impulso,menuAccess:["pedidos"],permissions:[permission]}),false);
  assert.equal(navigation.canOpenNavigationItem(item,{...impulso,menuAccess:[module],permissions:["orders.read"]}),false);
  assert.equal(navigation.canOpenNavigationItem(item,{...impulso,modules:{...impulso.modules,[module]:false}}),false);
  assert.equal(navigation.canOpenNavigationItem(item,context),false);
 }
});

test("el módulo contratado no reemplaza acceso de rol ni permiso de lectura",()=>{
 const combo=navigation.navigationGroups.flatMap(group=>group.items).find(item=>item.module==="combos");
 assert.equal(navigation.canOpenNavigationItem(combo,{...context,menuAccess:["productos"]}),false);
 assert.equal(navigation.canOpenNavigationItem(combo,{...context,permissions:["users.read"]}),false);
 assert.equal(navigation.canOpenNavigationItem(combo,{...context,modules:{...context.modules,combos:false}}),false);
 assert.equal(navigation.canOpenNavigationItem(combo,{...context,menuAccess:["combos"],permissions:["menu.read"]}),true);
});

test("el administrador de plataforma conserva el catálogo completo",()=>{
 assert.ok(keys({...context,user:{platformAdmin:true},modules:{}}).includes("compras"));
});

test("roles y permisos remotos se vuelven a consultar al cambiar empresa o módulos",()=>{
 const source=read("src/modules/identity/presentation/users-roles-manager.tsx");
 assert.ok(source.includes('queryKey:["roles",...planScope]'));
 assert.ok(source.includes('queryKey:["permission-catalog",session.organization?.id,session.user?.platformAdmin,session.modules]'));
 assert.ok(source.includes("loading=loading||catalog.isLoading"));
 assert.ok(source.includes("if(catalog.isError)return"));
 assert.ok(source.includes("catalog.refetch()"));
});

test("los gastos viven en la pestaña «Gastos» de Caja, solo con el módulo costos y permiso de ver gastos",async()=>{
 const {readFileSync}=await import("node:fs");
 const cash=readFileSync(new URL("../src/modules/operations/cash/presentation/cash-page.tsx",import.meta.url),"utf8");
 assert.match(cash,/const showExpenses=Boolean\(user\?\.platformAdmin\)\|\|\(Boolean\(modules\?\.costos\)&&can\("expenses\.read"\)\)/);
 assert.match(cash,/\.\.\.\(showExpenses\?\[\{value:"expenses"/);
 assert.match(cash,/tab==="expenses"\?\(can\("expenses\.read"\)\?<ExpensesPanel renderTabsBar=\{tabsBar\}\/>/);
 const routes=readFileSync(new URL("../src/shared/routing/page-routes.ts",import.meta.url),"utf8");
 assert.match(routes,/\{legacy:"\/expenses",canonical:"\/cash\?tab=expenses"\}/);
});
