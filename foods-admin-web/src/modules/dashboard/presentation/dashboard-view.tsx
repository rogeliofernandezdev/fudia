"use client";
import "./dashboard.css";
import Link from "next/link";
import {useState,type CSSProperties} from "react";
import {keepPreviousData,useQuery} from "@tanstack/react-query";
import {Icon,type IconName} from "@/design-system/icons";
import {PageHeader} from "@/design-system/page-header";
import {useSession} from "@/providers/session-context";
import {useSettings} from "@/providers/settings-context";
import {formatRegionalNumber} from "@/shared/i18n/regional-format";
import {pageRoutes} from "@/shared/routing/page-routes";
import {canOpenNavigationItem,navigationItemForPath} from "@/shell/navigation";
import {getDashboard} from "../infrastructure/dashboard-api";
import type {DashboardData,DashboardPeriodKey} from "../domain/types";
import {BarList,CountUp,DonutChart,RankTrack,TrendChart,type BarListItem,type DashTone,type TrendPoint} from "./dashboard-charts";
import {RecentOrders} from "./dashboard-orders";
import {DashboardSpotlight,SPOTLIGHT_SIZE} from "./dashboard-spotlight";
import {DashboardPeriodMenu,type DashboardPeriod} from "./dashboard-period-menu";

const periods:DashboardPeriod[]=[
  {key:"today",label:"Hoy",title:"Hoy"},
  {key:"7d",label:"7 días",title:"Últimos 7 días"},
  {key:"30d",label:"30 días",title:"Últimos 30 días"},
];

function day(value:string,options:Intl.DateTimeFormatOptions){return new Intl.DateTimeFormat("es",{...options,timeZone:"UTC"}).format(new Date(value+"T12:00:00Z"))}
const capitalize=(text:string)=>text.charAt(0).toUpperCase()+text.slice(1);
/** Paleta Dinely (2026-12-05): el efectivo en naranja de acción y los medios digitales en verde, violeta, celeste,
 * rosa y ámbar según su orden en el catálogo. El color sigue al medio, nunca a su posición en el anillo. */
const digitalTones:DashTone[]=["green","violet","sky","pink","amber"];
function methodTone(item:{affectsCash?:boolean;digitalIndex?:number}):DashTone{return item.affectsCash?"primary":item.digitalIndex===undefined?"gray":digitalTones[item.digitalIndex%digitalTones.length]}
/** Canal por su identidad: Salón naranja, Recojo y Mostrador ámbar, Delivery verde, WhatsApp violeta. */
const channelTones:Record<string,DashTone>={salon:"primary",recojo:"amber",mostrador:"amber",delivery:"green",whatsapp:"violet"};
/** Duración legible: «45 min», «1 h», «1 h 35 min». */
function formatMinutes(total:number){const hours=Math.floor(total/60),minutes=total%60;return hours?`${hours} h${minutes?` ${minutes} min`:""}`:`${minutes} min`}
/** «04» → «Mesa 04»; un nombre que ya empieza con «Mesa» se respeta tal cual. */
function tableTitle(name:string){const trimmed=name.trim();return /^mesa\b/i.test(trimmed)?trimmed:`Mesa ${trimmed}`}

/** Accesos rápidos (portada Dinely): destino fijo con su propio tono, para que el color no cambie si falta otro acceso. */
type QuickTone="orange"|"green"|"sky"|"violet"|"amber"|"pink";
/** `hint`: segunda línea corta del mosaico (Dinely «POS / manual»), siempre en una línea. */
const quickActions:Array<{href:string;label:string;hint:string;icon:IconName;tone:QuickTone}>=[
  {href:pageRoutes.orders,label:"Pedidos",hint:"Alta y estado",icon:"shoppingBagCheck",tone:"orange"},
  {href:pageRoutes.diningRoom,label:"Salón",hint:"Mesas en vivo",icon:"tables",tone:"green"},
  {href:pageRoutes.kitchen,label:"Cocina",hint:"Comandas",icon:"chefHat",tone:"sky"},
  {href:pageRoutes.pos,label:"Cobros",hint:"Cobrar cuentas",icon:"register",tone:"violet"},
  {href:pageRoutes.cash,label:"Caja",hint:"Turno y arqueo",icon:"cash",tone:"amber"},
  {href:pageRoutes.reservations,label:"Reservas",hint:"Agenda del día",icon:"calendarEvent",tone:"pink"},
];

type Change={value:string;direction:"up"|"down"|"flat"};
type RankItem={key:string;name:string;qty:number;revenue:number;ranked:boolean};
/** Punto de color del estado de cada cifra de «Ahora mismo». */
type AreaTone="primary"|"indigo"|"orange"|"purple"|"green"|"navy";
type AreaPanel={title:string;href:string;rows:{label:string;value:string;tone?:AreaTone}[]};
type ReviewItem={count:number;title:string;href:string};

export function DashboardView(){
  const session=useSession();
  const{user,location,organization,modules}=session;
  const enabled=(module:string)=>Boolean(user?.platformAdmin||modules?.[module]);
  const canOpen=(href:string)=>{const item=navigationItemForPath(href);return Boolean(item&&user&&canOpenNavigationItem(item,{...session,user,modules:modules??{}}))};
  const settings=useSettings();
  const[period,setPeriod]=useState<DashboardPeriodKey>("today");
  const query=useQuery({queryKey:["dashboard",organization?.id,location?.id,period],queryFn:()=>getDashboard(period),meta:{live:["orders","payments","cash","availability","reservations"],poll:30000,liveThrottle:15_000},placeholderData:keepPreviousData});
  const data=query.data;
  const money=(value:string|number)=>{
    const n=Number(value||0);
    const formatted=formatRegionalNumber(Math.abs(n),location?.country,{minimumFractionDigits:settings.currencyDecimals,maximumFractionDigits:settings.currencyDecimals});
    const sign=n<0?"-":"";
    return settings.currencyPosition==="before"?sign+settings.currencySymbol+" "+formatted:sign+formatted+" "+settings.currencySymbol;
  };
  const compact=(value:string|number)=>formatRegionalNumber(Number(value||0),location?.country,{maximumFractionDigits:0});
  const firstName=(user?.name??"Admin").split(" ")[0];
  const canCreateOrder=Boolean(session.can?.("orders.manage"))&&canOpen(pageRoutes.orders);
  // Cabecera de la portada Dinely: periodo y Nuevo pedido, sin ruta de navegación (es la página de inicio).
  // La base de comparación se dice una sola vez, debajo del título.
  const header=(comparison?:string)=><PageHeader title={`Hola, ${firstName}`} breadcrumb={false} description={comparison?`Comparado con ${comparison}`:undefined} action={<>
    <DashboardPeriodMenu periods={periods} value={period} onChange={setPeriod}/>
    {canCreateOrder&&<Link href={`${pageRoutes.orders}?new=1`} className="button primary"><Icon name="plus" size={18}/><span>Nuevo pedido</span></Link>}
  </>}/>;
  // Los accesos no dependen de los datos: se muestran también mientras carga o si la lectura falla.
  const shortcuts=quickActions.filter(item=>canOpen(item.href));
  const quick=shortcuts.length>0&&<nav className="dash-quick" aria-label="Accesos rápidos">
    <header><h2>Accesos rápidos</h2><p>Ve directo a lo que necesitas</p></header>
    <ul>{shortcuts.map(item=><li key={item.href}><Link href={item.href} className={`dash-quick-tile ${item.tone}`}><span className="dash-quick-icon" aria-hidden="true"><Icon name={item.icon} size={24}/></span><span className="dash-quick-copy"><b>{item.label}</b><small>{item.hint}</small></span></Link></li>)}</ul>
  </nav>;

  if(query.isLoading)return <>{header()}{quick}<DashboardSkeleton/></>;
  if(query.isError)return <>{header()}{quick}<section className="panel catalog-state error"><span><Icon name="alert"/></span><b>No pudimos cargar el panel</b><p>{query.error.message}</p><button className="button secondary" onClick={()=>void query.refetch()}>Reintentar</button></section></>;
  if(!data?.operations)return <>{header()}{quick}<section className="panel catalog-state error"><Icon name="alert"/><b>Resumen no disponible</b><p>No pudimos leer el estado del restaurante. Inténtalo nuevamente.</p><button className="button secondary" onClick={()=>void query.refetch()}>Reintentar</button></section></>;
  const operations=data.operations;
  // Las etiquetas siguen al periodo de los datos mostrados, también mientras llega el siguiente.
  const shown=periods.find(item=>item.key===data.period?.key)??periods.find(item=>item.key===period)??periods[0];

  // Comparación cortada a la misma hora local: mismo día de la semana pasada para hoy; ventana anterior para 7 y 30 días.
  const previous=data.previous;
  const isToday=data.period?.key==="today";
  const lastWeekday=isToday&&previous?.from?day(previous.from,{weekday:"long"}):"";
  const comparison=lastWeekday?`el ${lastWeekday} pasado a esta hora`:`los ${data.period?.days??0} días anteriores`;
  const change=(current:number,before:number|undefined):Change|undefined=>{
    if(before===undefined||before<=0)return undefined;
    const value=Math.round(((current-before)/before)*100);
    return {value:`${value>0?"+":""}${value}%`,direction:value>0?"up":value<0?"down":"flat"};
  };
  const salesNet=Number(data.salesNet)||0;
  const salesChange=change(salesNet,previous?Number(previous.salesNet)||0:undefined);
  const ordersChange=change(data.paidOrders,previous?.paidOrders);
  // Sin pedidos no hay promedio que comparar: se omite la variación.
  const ticketChange=data.paidOrders>0?change(Number(data.averageTicket)||0,previous?Number(previous.averageTicket)||0:undefined):undefined;
  const compared=Boolean(salesChange||ordersChange||ticketChange);

  // Tendencia: horas con movimiento hoy o el mismo día de la semana pasada, hasta la hora en curso (hoy),
  // o todos los días del periodo. La serie anterior va completa como referencia; la actual se detiene en «now».
  const rawPoints=data.trend?.points??[];
  const hourly=data.trend?.granularity==="hour";
  const nowHour=hourly&&data.trend?.now?Number(data.trend.now):undefined;
  const points:TrendPoint[]=hourly?(()=>{
    const byHour=new Map(rawPoints.map(point=>[Number(point.key),point]));
    if(!byHour.size)return [];
    const hours=Array.from(byHour.keys()).concat(nowHour===undefined?[]:[nowHour]);
    const single=new Set(hours).size===1;
    const first=Math.max(0,Math.min(...hours)-(single?1:0));
    const last=Math.min(23,Math.max(...hours)+(single?1:0));
    return Array.from({length:last-first+1},(_,index)=>{
      const hour=first+index;const point=byHour.get(hour);
      return {key:String(hour),tick:String(hour).padStart(2,"0"),title:`${String(hour).padStart(2,"0")}:00`,value:Number(point?.current)||0,previous:Number(point?.previous)||0,orders:point?.orders??0,future:nowHour!==undefined&&hour>nowHour};
    });
  })():rawPoints.map((point,index)=>({key:point.key,tick:index===rawPoints.length-1?"Hoy":data.period?.days===7?day(point.key,{weekday:"short"}):day(point.key,{day:"numeric"}),title:capitalize(day(point.key,{weekday:"long",day:"numeric",month:"short"})),value:Number(point.current)||0,previous:Number(point.previous)||0,orders:point.orders,future:false}));
  const hasTrend=points.some(point=>point.value!==0||point.previous!==0);
  const trendSeries={current:shown.key==="today"?"Hoy":shown.title,previous:lastWeekday?capitalize(`${lastWeekday} pasado`):`${data.period?.days??0} días anteriores`};
  const peak=points.reduce<TrendPoint|null>((best,point)=>!best||point.value>best.value?point:best,null);

  // Ritmo del día: lo cobrado hoy frente al día completo de la semana pasada (solo «Hoy»).
  const previousDayTotal=isToday?points.reduce((sum,point)=>sum+point.previous,0):0;
  const pace=previousDayTotal>0?Math.max(0,salesNet)/previousDayTotal:undefined;
  // Canal y medio de pago muestran importe y participación; el canal suma sus pedidos y promedio (su suma es «Pedidos»).
  const breakdown=(items:DashboardData["salesByChannel"]|undefined,tone:(item:DashboardData["salesByChannel"][number])=>DashTone):BarListItem[]=>(items??[]).map(item=>({key:item.value,label:item.label,value:Number(item.total)||0,tone:tone(item),detail:item.orders?`${item.orders} ${item.orders===1?"pedido":"pedidos"} · promedio ${money(item.averageTicket??0)}`:undefined}));
  const allCategories=(data.salesByCategory??[]).map(item=>({key:item.name,name:item.name,qty:Number(item.qty)||0,revenue:Number(item.revenue)||0,ranked:true}));
  const otherCategories=allCategories.slice(5);
  const categories:RankItem[]=[
    ...allCategories.slice(0,5),
    ...(otherCategories.length?[{key:"__other",name:`Otras ${otherCategories.length} categorías`,qty:otherCategories.reduce((sum,item)=>sum+item.qty,0),revenue:otherCategories.reduce((sum,item)=>sum+item.revenue,0),ranked:false}]:[]),
  ];
  // Los productos más vendidos viven solo en «Destacados» (con su foto); aquí, solo categorías.
  const spotlightTitle=shown.key==="today"?"Destacados de hoy":`Destacados · ${shown.label}`;

  // Cada número de la operación aparece una sola vez: lo pendiente de cobro vive en el indicador «Por cobrar».
  const areas:AreaPanel[]=[];
  if(enabled("pedidos")||enabled("mesas")||enabled("reservas"))areas.push({title:"Atención",href:enabled("mesas")?pageRoutes.diningRoom:pageRoutes.orders,rows:[
    {label:"Pedidos activos",value:String(data.openOrders),tone:"primary"},
    ...(enabled("reservas")?[{label:"Reservas de hoy",value:String(data.reservationsToday)}]:[]),
  ]});
  // Mesas con los mismos términos del Salón; los tiempos se miden desde el primer pedido aún activo de cada mesa.
  if(enabled("mesas"))areas.push({title:"Mesas",href:pageRoutes.diningRoom,rows:[
    {label:"Ocupadas",value:`${operations.tablesOccupied} de ${operations.tablesTotal}`,tone:"primary"},
    {label:"Libres",value:String(Math.max(0,operations.tablesTotal-operations.tablesOccupied)),tone:"green"},
    ...(operations.tableMinutesAverage!=null&&operations.tablesOccupied>0?[{label:"Tiempo promedio",value:formatMinutes(operations.tableMinutesAverage)}]:[]),
    ...(operations.oldestTable?[{label:"Más tiempo",value:`${tableTitle(operations.oldestTable.name)} · ${formatMinutes(operations.oldestTable.minutes)}`}]:[]),
  ]});
  if(enabled("cocina"))areas.push({title:"Cocina",href:pageRoutes.kitchen,rows:[
    {label:"Por preparar",value:String(operations.kitchenConfirmed),tone:"indigo"},
    {label:"En preparación",value:String(operations.kitchenPreparing),tone:"orange"},
    {label:"Por entregar",value:String(operations.readyOrders),tone:"purple"},
  ]});
  if(enabled("delivery"))areas.push({title:"Delivery",href:pageRoutes.delivery,rows:[
    {label:"Por despachar",value:String(operations.deliveryPending),tone:"orange"},
    {label:"En camino",value:String(operations.deliveryInTransit),tone:"navy"},
  ]});
  if(enabled("caja"))areas.push({title:"Caja",href:pageRoutes.cash,rows:[
    {label:"Turnos abiertos",value:`${operations.openCashShifts} de ${operations.activeCashRegisters}`},
    {label:"Efectivo en caja",value:operations.cashBalance===null?"Importe reservado":money(operations.cashBalance),tone:"green"},
  ]});
  const review=([
    {count:data.criticalStock,title:"Stock crítico",href:pageRoutes.inventory},
    {count:data.purchasesToApprove,title:"Compras por aprobar",href:pageRoutes.purchases},
    {count:operations.soldOutProducts,title:"Productos agotados",href:pageRoutes.availability},
  ] satisfies ReviewItem[]).filter(item=>item.count>0&&enabled(navigationItemForPath(item.href)?.module??""));
  const pendingOrders=operations.unpaidOrders+operations.partialOrders;
  const showOrders=enabled("pedidos")&&canOpen(pageRoutes.orders);

  // Variación como texto de color con flecha (Dinely); sin base de comparación no hay porcentaje que mostrar.
  const changeLine=(item:Change|undefined,before?:string)=>item?<p className={"dash-change "+item.direction}><b><Icon name={item.direction==="up"?"arrowUpRight":item.direction==="down"?"arrowDownRight":"minus"} size={14}/>{item.value}</b>{before&&<span>{before}</span>}</p>:null;
  // Entrada escalonada en orden de lectura.
  const enter=(index:number):CSSProperties=>({animationDelay:`${index*50}ms`});

  return <>
    {header(compared?comparison:undefined)}
    {quick}
    <div className={"dash-board"+(query.isPlaceholderData?" refreshing":"")} aria-busy={query.isFetching}>
      <DashboardSpotlight className="dash-enter" style={enter(0)} title={spotlightTitle} products={data.topProducts} money={money} units={compact} menuHref={canOpen(pageRoutes.products)?pageRoutes.products:undefined}/>
      <section className="dash-kpis" aria-label={`Indicadores · ${shown.title}`}>
        <article className="panel dash-kpi lead dash-enter" style={enter(1)}>
          <div className="dash-kpi-head"><span className="dash-kpi-icon" aria-hidden="true"><Icon name="sales" size={24}/></span>{canOpen(pageRoutes.sales)&&<Link href={pageRoutes.sales} className="dash-kpi-link" aria-label="Ver detalle de ventas"><Icon name="arrowUpRight" size={18}/></Link>}</div>
          <small>Ventas</small>
          <strong><CountUp value={salesNet} format={money}>{money(data.salesNet)}</CountUp></strong>
          {changeLine(salesChange,previous?`Antes: ${money(previous.salesNet)}`:undefined)}
          {pace!==undefined&&<div className="dash-pace"><p><b>{Math.round(pace*100)}%</b> de lo vendido el {lastWeekday} completo</p><RankTrack ratio={Math.min(1,pace)} index={0}/></div>}
        </article>
        <article className="panel dash-kpi green dash-enter" style={enter(2)}>
          <div className="dash-kpi-head"><span className="dash-kpi-icon" aria-hidden="true"><Icon name="receipt" size={24}/></span></div>
          <small>Pedidos</small>
          <strong><CountUp value={data.paidOrders} format={compact}>{String(data.paidOrders)}</CountUp></strong>
          {changeLine(ordersChange)}
        </article>
        <article className="panel dash-kpi violet dash-enter" style={enter(3)}>
          <div className="dash-kpi-head"><span className="dash-kpi-icon" aria-hidden="true"><Icon name="payment" size={24}/></span></div>
          <small>Promedio</small>
          <strong><CountUp value={Number(data.averageTicket)||0} format={money}>{money(data.averageTicket)}</CountUp></strong>
          {changeLine(ticketChange)}
        </article>
        {/* Saldo en vivo: no depende del periodo y no lleva variación. */}
        <article className="panel dash-kpi amber live dash-enter" style={enter(4)}>
          <div className="dash-kpi-head"><span className="dash-kpi-icon" aria-hidden="true"><Icon name="wallet" size={24}/></span></div>
          <small>Por cobrar</small>
          <strong><CountUp value={Number(operations.pendingBalance)||0} format={money}>{money(operations.pendingBalance)}</CountUp></strong>
          {pendingOrders>0&&<p className="dash-kpi-note">{`${pendingOrders} ${pendingOrders===1?"pedido":"pedidos"}${operations.partialOrders?` · ${operations.partialOrders} con pago parcial`:""}`}</p>}
        </article>
      </section>

      <div className="dash-row wide">
        <section className="panel dash-card dash-trend-card dash-enter" style={enter(5)} aria-label={`Evolución de ventas · ${shown.title}`}>
          <header>
            <h2>Evolución de ventas</h2>
            {/* El importe del pico ya está rotulado en el gráfico: aquí solo cuándo ocurrió. */}
            {peak&&peak.value>0&&<p className="dash-trend-peak"><small>{hourly?"Hora pico":"Mejor día"}</small><b>{peak.title}</b></p>}
          </header>
          {hasTrend?<TrendChart label={`Ventas · ${shown.title}`} points={points} format={money} compact={compact} live={shown.key==="today"} series={trendSeries}/>:<div className="dashboard-empty"><Icon name="sales" size={20}/><b>{shown.key==="today"?"Aún no hay ventas cobradas hoy":"Sin ventas en este periodo"}</b><p>El gráfico aparecerá con el primer cobro.</p></div>}
        </section>
        <section className="panel dash-card dash-enter" style={enter(6)}>
          <header><h2>Medios de pago</h2></header>
          <DonutChart label="Cobros por medio de pago" items={breakdown(data.salesByPaymentMethod,methodTone)} format={money} empty={{icon:"payment",title:"Sin cobros registrados",text:"Los medios de pago aparecerán con el primer cobro."}}/>
        </section>
      </div>

      {/* Sin huecos: a la izquierda los pedidos recientes y, debajo, categorías y canales llenan hasta el pie de «Ahora mismo». */}
      <div className="dash-row wide dash-split">
        <div className="dash-stack">
          {showOrders&&<RecentOrders className="dash-enter" style={enter(7)}/>}
          <div className="dash-row half dash-stack-fill">
            <section className="panel dash-card dash-ranking dash-enter" style={enter(9)} aria-label="Ventas por categoría">
              <header><h2>Ventas por categoría</h2></header>
              {categories.length?<ol className="top-list">{categories.map((item,index)=><li className="top-product" key={item.key}>
                <span className={"rank"+(item.ranked?"":" empty")} aria-hidden={!item.ranked||undefined}>{item.ranked?index+1:""}</span>
                <span className="top-copy"><b>{item.name}</b><span className="qty">{item.qty} {item.qty===1?"unidad":"unidades"}</span></span>
                <span className="top-revenue">{money(item.revenue)}</span>
              </li>)}</ol>:<div className="dashboard-empty compact"><Icon name="layers" size={20}/><b>Sin categorías vendidas</b><p>Aparecerán después de registrar cobros.</p></div>}
            </section>
            <section className="panel dash-card dash-enter" style={enter(10)}>
              <header><h2>Ventas por canal</h2></header>
              <BarList label="Ventas por canal" items={breakdown(data.salesByChannel,item=>channelTones[item.value]??"gray")} format={money} empty={{icon:"orders",title:"Sin ventas por canal",text:"Aparecerán con el primer cobro del periodo."}}/>
            </section>
          </div>
        </div>
        <section className="panel dash-card dash-now dash-enter" style={enter(8)} aria-label="Estado actual del restaurante">
          <header><h2>Ahora mismo</h2><span className="dash-live"><i aria-hidden="true"/>En vivo</span></header>
          {areas.length>0&&<div className="dash-now-areas">{areas.map(area=><div className="dash-area" key={area.title}>
            <div className="dash-area-title"><h3>{area.title}</h3>{canOpen(area.href)&&<Link href={area.href} className="dash-area-link" aria-label={`Ver ${area.title.toLowerCase()}`}><Icon name="chevron" size={16}/></Link>}</div>
            <dl>{area.rows.map(row=><div key={row.label}><dt><i className={"dash-dot "+(row.tone??"neutral")} aria-hidden="true"/>{row.label}</dt><dd>{row.value}</dd></div>)}</dl>
          </div>)}</div>}
          <div className="dash-review">
            <h3>Por revisar</h3>
            {review.length?<ul>{review.map(item=>{const content=<><span>{item.title}</span><b>{item.count}</b></>;return <li key={item.title}>{canOpen(item.href)?<Link className="dash-review-row" href={item.href}>{content}<Icon name="chevron" size={16}/></Link>:<div className="dash-review-row">{content}</div>}</li>})}</ul>:<p className="dash-review-ok"><Icon name="check" size={16}/>Sin pendientes por revisar</p>}
          </div>
        </section>
      </div>
    </div>
  </>;
}

function DashboardSkeleton(){
  const head=<header><i className="sk" style={{width:"var(--size-150)",height:"var(--size-14)"}}/></header>;
  return <div className="dash-board dashboard-skeleton" aria-label="Cargando reportes" aria-busy="true">
    <section className="panel dash-card dash-spotlight">{head}<ol className="dash-spotlight-grid">{Array.from({length:SPOTLIGHT_SIZE},(_,index)=><li className="dash-food" key={index}><i className="sk dash-food-thumb"/><div className="dash-food-body"><i className="sk" style={{width:"70%",height:"var(--size-12)"}}/><i className="sk" style={{width:"50%",height:"var(--size-12)"}}/></div></li>)}</ol></section>
    <section className="dash-kpis">{Array.from({length:4},(_,index)=><article className="panel dash-kpi dashboard-skeleton-kpi" key={index}><i className="sk" style={{width:"var(--size-52)",height:"var(--size-52)",borderRadius:"50%"}}/><i className="sk" style={{width:"var(--size-80)",height:"var(--size-11)"}}/><i className="sk" style={{width:"var(--size-130)",height:"var(--size-26)"}}/><i className="sk" style={{width:"var(--size-100)",height:"var(--size-10)"}}/></article>)}</section>
    <div className="dash-row wide">
      <section className="panel dash-card dash-trend-card">
        {head}
        <div className="dashboard-skeleton-chart">{[30,42,36,55,48,64,52,70,58,76,62,84].map((height,index)=><span className="sk" key={index} style={{height:height+"%"}}/>)}</div>
      </section>
      <section className="panel dash-card">{head}<div className="dashboard-skeleton-ring"><i className="sk" style={{width:"var(--size-150)",height:"var(--size-150)",borderRadius:"50%"}}/></div></section>
    </div>
    <div className="dash-row wide dash-split">
      <div className="dash-stack">
        <section className="panel dash-card">{head}<ul className="dashboard-skeleton-rows">{Array.from({length:4},(_,row)=><li key={row}><i className="sk" style={{width:"var(--size-36)",height:"var(--size-36)",borderRadius:"50%"}}/><i className="sk" style={{width:"var(--size-150)",height:"var(--size-11)"}}/><i className="sk" style={{width:"var(--size-70)",height:"var(--size-11)",marginLeft:"auto"}}/></li>)}</ul></section>
        <div className="dash-row half dash-stack-fill">
          <section className="panel dash-card dash-ranking">{head}<ol className="top-list">{Array.from({length:4},(_,index)=><li className="top-product dashboard-skeleton-product" key={index}><i className="sk" style={{width:"var(--size-46)",height:"var(--size-46)",borderRadius:"var(--radius-tile)"}}/><span className="top-copy"><i className="sk" style={{width:"var(--size-150)",height:"var(--size-11)"}}/><i className="sk" style={{width:"var(--size-70)",height:"var(--size-10)"}}/></span><i className="sk" style={{width:"var(--size-60)",height:"var(--size-11)"}}/></li>)}</ol></section>
          <section className="panel dash-card">{head}<ul className="dash-bars">{Array.from({length:3},(_,row)=><li key={row}><div className="dash-bar-copy"><i className="sk" style={{width:"var(--size-100)",height:"var(--size-11)"}}/><i className="sk" style={{width:"var(--size-60)",height:"var(--size-11)"}}/></div><i className="sk" style={{width:"100%",height:"var(--size-8)",borderRadius:"var(--radius-pill)"}}/></li>)}</ul></section>
        </div>
      </div>
      <section className="panel dash-card dash-now">
        {head}
        <div className="dash-now-areas">{Array.from({length:4},(_,index)=><div className="dash-area dashboard-skeleton-operation" key={index}><i className="sk" style={{width:"var(--size-80)",height:"var(--size-12)"}}/><i className="sk" style={{width:"100%",height:"var(--size-10)"}}/><i className="sk" style={{width:"70%",height:"var(--size-10)"}}/></div>)}</div>
        <div className="dash-review dashboard-skeleton-review"><i className="sk" style={{width:"var(--size-80)",height:"var(--size-12)"}}/><i className="sk" style={{width:"100%",height:"var(--size-44)"}}/></div>
      </section>
    </div>
  </div>;
}
