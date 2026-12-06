import type {IconName} from "@/design-system/icons";
import {pageRoutes} from "@/shared/routing/page-routes";
import type {SessionContextResponse} from "@/shared/session/session-api";

export type NavItem={
  href:string;
  name:string;
  icon:IconName;
  module:string;
  access?:string;
  platformAdminOnly?:boolean;
  permission?:string;
};
export type NavGroup={label:string;items:NavItem[]};

export const navigationGroups:NavGroup[]=[
 {label:"CONTROL",items:[{href:pageRoutes.dashboard,name:"Dashboard",icon:"dashboard",module:"reportes",access:"dashboard",permission:"dashboard.read"},{href:pageRoutes.sales,name:"Ventas",icon:"sales",module:"reportes",access:"ventas",permission:"orders.read"},{href:pageRoutes.reports,name:"Informes",icon:"trendingUp",module:"reportes",access:"informes",permission:"dashboard.read"},{href:pageRoutes.receipts,name:"Comprobantes",icon:"receipt",module:"facturacion",access:"comprobantes",permission:"orders.read"}]},
 {label:"OPERACIÓN",items:[{href:pageRoutes.pos,name:"Cobros",icon:"register",module:"pos",permission:"orders.read"},{href:pageRoutes.orders,name:"Pedidos",icon:"shoppingBagCheck",module:"pedidos",permission:"orders.read"},{href:pageRoutes.diningRoom,name:"Salón",icon:"tables",module:"pedidos",access:"salon",permission:"orders.read"},{href:pageRoutes.kitchen,name:"Cocina",icon:"chefHat",module:"cocina",permission:"orders.read"},{href:pageRoutes.tables,name:"Mesas y zonas",icon:"grid",module:"mesas",permission:"tables.read"},{href:pageRoutes.cash,name:"Caja y turnos",icon:"cash",module:"caja",permission:"cash.read"},{href:pageRoutes.reservations,name:"Reservas",icon:"calendarEvent",module:"reservas",permission:"reservations.read"},{href:pageRoutes.callCenter,name:"Call center",icon:"phone",module:"call_center"},{href:pageRoutes.qrMenu,name:"Carta digital QR",icon:"qr",module:"carta_qr"},{href:pageRoutes.kiosk,name:"Kiosco de autoservicio",icon:"kiosk",module:"kiosco"}]},
 {label:"CARTA Y PRODUCCIÓN",items:[{href:pageRoutes.products,name:"Carta y productos",icon:"menuBook",module:"productos",permission:"menu.read"},{href:pageRoutes.availability,name:"Disponibilidad",icon:"availability",module:"productos",access:"disponibilidad",permission:"menu.read"},{href:pageRoutes.combos,name:"Menús y combos",icon:"combo",module:"combos",permission:"menu.read"},{href:pageRoutes.recipes,name:"Recetas",icon:"cookingPot",module:"recetas",permission:"menu.read"},{href:pageRoutes.preparations,name:"Preparaciones",icon:"flame",module:"recetas",access:"preparaciones",permission:"menu.read"}]},
 {label:"ABASTECIMIENTO",items:[{href:pageRoutes.inventory,name:"Inventario",icon:"package",module:"inventario",permission:"inventory.read"},{href:pageRoutes.stockLedger,name:"Kardex",icon:"ledger",module:"kardex",permission:"inventory.read"},{href:pageRoutes.purchases,name:"Compras",icon:"cart",module:"compras",permission:"purchases.read"},{href:pageRoutes.logistics,name:"Logística",icon:"route",module:"logistica"}]},
 {label:"DELIVERY",items:[{href:pageRoutes.delivery,name:"Delivery",icon:"truck",module:"whatsapp_bot",platformAdminOnly:true}]},
 {label:"NEGOCIO",items:[{href:pageRoutes.customers,name:"Clientes",icon:"users",module:"clientes",permission:"customers.read"},{href:pageRoutes.crm,name:"CRM y fidelización",icon:"heart",module:"crm"},{href:pageRoutes.loyaltyPoints,name:"Plaza puntos",icon:"star",module:"puntos"},{href:pageRoutes.offers,name:"Ofertas y descuentos",icon:"speakerphone",module:"ofertas"},{href:pageRoutes.staff,name:"Personal y asistencias",icon:"userCheck",module:"personal"},{href:pageRoutes.locations,name:"Locales",icon:"mapPin",module:"locales",permission:"organizations.read"}]},
 {label:"INTELIGENCIA",items:[{href:pageRoutes.businessIntelligence,name:"Restaurant BI",icon:"pie",module:"bi"},{href:pageRoutes.appManager,name:"App manager",icon:"phoneApp",module:"app_manager"}]},
 {label:"CONFIGURACIÓN",items:[{href:pageRoutes.organizationSettings,name:"Mi restaurante",icon:"store",module:"locales",access:"mi_restaurante",permission:"organizations.read"},{href:pageRoutes.taxSettings,name:"Impuestos",icon:"percent",module:"fiscal",permission:"organizations.read"},{href:pageRoutes.paymentMethods,name:"Medios de pago",icon:"payment",module:"fiscal",access:"medios_pago",permission:"organizations.read"},{href:pageRoutes.usersSettings,name:"Usuarios y roles",icon:"shieldLock",module:"usuarios",permission:"users.read"},{href:pageRoutes.billingSettings,name:"Facturación",icon:"receipt",module:"facturacion",permission:"organizations.read"},{href:pageRoutes.modulesSettings,name:"Módulos",icon:"layers",module:"fiscal",platformAdminOnly:true},{href:pageRoutes.companiesSettings,name:"Empresas y planes",icon:"contract",module:"locales",platformAdminOnly:true},{href:pageRoutes.platformGlobalSettings,name:"Países y WhatsApp",icon:"whatsapp",module:"integraciones",platformAdminOnly:true},{href:pageRoutes.integrationsSettings,name:"Integraciones",icon:"plug",module:"integraciones"}]}
];

type AccessContext=Pick<SessionContextResponse,"user"|"modules"|"menuAccess"|"permissions"|"cashCollection">;

export function accessKey(item:NavItem){return item.access??item.module}

export function moduleIsActive(modules:Record<string,boolean>,key:string){
  if(!modules[key])return false;
  if(key==="recetas")return modules.inventario!==false;
  return true;
}

export function canOpenNavigationItem(item:NavItem,context:AccessContext){
  if(context.user.platformAdmin)return true;
  if(item.platformAdminOnly)return false;
  if(!moduleIsActive(context.modules,item.module))return false;
  if(item.module==="pos"&&context.cashCollection)return true;
  if(!(context.menuAccess.includes("*")||context.menuAccess.includes(accessKey(item))))return false;
  if(item.permission&&!(context.permissions.includes("*")||context.permissions.includes(item.permission)))return false;
  return true;
}

export function visibleNavigation(context:AccessContext){
  return navigationGroups
    .map(group=>({...group,items:group.items.filter(item=>canOpenNavigationItem(item,context))}))
    .filter(group=>group.items.length>0);
}

/** Dashboard when the account can open it (administrators); otherwise the role's first active option. */
export function firstAccessibleRoute(context:AccessContext){
  const dashboard=navigationItemForPath(pageRoutes.dashboard);
  if(dashboard&&canOpenNavigationItem(dashboard,context))return pageRoutes.dashboard;
  return visibleNavigation(context)[0]?.items[0]?.href??pageRoutes.noAccess;
}

/** Resolve generic entry points without granting access to an unavailable dashboard. */
export function accessibleLandingRedirect(path:string,context:AccessContext){
  if(path===pageRoutes.home)return firstAccessibleRoute(context);
  const dashboard=navigationItemForPath(pageRoutes.dashboard);
  if(path===pageRoutes.dashboard&&dashboard&&!canOpenNavigationItem(dashboard,context))return firstAccessibleRoute(context);
  return null;
}

export function navigationItemForPath(path:string){
  return navigationGroups
    .flatMap(group=>group.items)
    .sort((a,b)=>b.href.length-a.href.length)
    .find(item=>path===item.href||path.startsWith(item.href+"/"));
}

/** Grupo del menú que contiene la ruta: alimenta la ruta de navegación de `PageHeader`. */
export function navigationGroupForPath(path:string){
  const item=navigationItemForPath(path);
  return item?navigationGroups.find(group=>group.items.includes(item)):undefined;
}
