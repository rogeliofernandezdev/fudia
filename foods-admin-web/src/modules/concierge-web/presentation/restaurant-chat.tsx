"use client";

import Image from "next/image";
import {Fragment,useEffect,useRef,useState} from "react";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {IconAdjustmentsHorizontal,IconBuildingStore,IconCalendarCheck,IconCalendarEvent,IconCheck,IconChecks,IconChefHat,IconChevronRight,IconDotsVertical,IconHandStop,IconMapPin,IconMoped,IconNote,IconPlus,IconReceipt,IconRoute,IconSend2,IconShoppingBag,IconToolsKitchen2,IconTrash,IconX} from "@tabler/icons-react";
import {Button,Input,ModalBody,ModalFooter,ModalHeader,Skeleton} from "@/design-system";
import {Dialog} from "@/design-system/dialog";
import {plainText} from "@/shared/format/plain-text";
import type {ChatAction,ChatInput,ChatMessage,ChatProduct,ChatTracking,ProductOptions} from "../domain/types";
import {chatMenuEventsUrl,clearChatTracking,loadChat,loadChatMenu,loadProductOptions,newChatRequestId,openChat,sendChatInput} from "../infrastructure/chat-api";
import {trackingFinished} from "../domain/tracking";
import {useQueryEvents} from "@/shared/live/use-query-events";
import {refreshQueriesAfterWrite} from "@/shared/live/confirmed-queries";
import {OrderTracking} from "./order-tracking";
import {ReservationCard} from "./reservation-card";
import {useChatEvents} from "./use-chat-events";
import "./restaurant-chat.css";

// Solo énfasis de texto: React escapa el contenido y nunca interpreta HTML.
// Los mensajes históricos conservan su lectura sin las comillas anteriores.
export function ChatMessageText({text,assistant}:{text:string;assistant:boolean}) {
  if (!assistant) return <>{text}</>;
  const content=text.replace(/«(Carta|Mi pedido|Confirmar pedido)»/g,"**$1**").replace(/[«»]/g,"");
  return <>{content.split(/(\*\*[^*\n]+\*\*)/g).map((part,index)=>part.startsWith("**")&&part.endsWith("**")&&part.length>4?<strong key={index}>{part.slice(2,-2)}</strong>:part.replace(/\*/g,""))}</>;
}

// `first` marca el primer mensaje de un grupo del mismo emisor: solo ese lleva la punta de la burbuja.
function Message({message,first}:{message:ChatMessage;first:boolean}) {
  const outgoing=message.role==="user";
  if(!outgoing&&message.reservation)return <ReservationCard reservation={message.reservation} createdAt={message.createdAt}/>;
  return <article className={`restaurant-chat-message ${outgoing?"is-outgoing":"is-incoming"}${first?" is-first":""}`} aria-label={outgoing?"Tu mensaje":"Mensaje del restaurante"}>
    {message.imageUrl&&<Image className="restaurant-chat-message-image" src={message.imageUrl} alt={message.text||"Imagen compartida por el restaurante"} width={480} height={320} unoptimized/>}
    {message.text&&<p><ChatMessageText text={message.text} assistant={!outgoing}/></p>}
    <footer><time dateTime={new Date(message.createdAt*1000).toISOString()}>{new Date(message.createdAt*1000).toLocaleTimeString(undefined,{hour:"2-digit",minute:"2-digit"})}</time>{outgoing&&(message.status==="sent"?<IconChecks className="restaurant-chat-read" size={16} aria-label="Procesado"/>:<IconCheck size={16} aria-label="Recibido"/>)}</footer>
  </article>;
}

function OptionsEditor({qr,product,currency,onClose,onAdd}:{qr:string;product:ChatProduct;currency:string;onClose:()=>void;onAdd:(action:ChatAction)=>void}) {
  const options=useQuery({queryKey:["chat-options",qr,product.productId],queryFn:()=>loadProductOptions(qr,product.productId),staleTime:0,retry:false});
  const [selected,setSelected]=useState<Record<string,string[]>>({});
  const [note,setNote]=useState("");
  const valid=options.data?.detail.groups.every(group=>(selected[group.id]?.length??0)>=Math.max(group.minSelections,group.required?1:0)&&(selected[group.id]?.length??0)<=group.maxSelections);
  const toggle=(group:ProductOptions["detail"]["groups"][number],id:string)=>setSelected(current=>{
    const values=current[group.id]??[];
    return {...current,[group.id]:values.includes(id)?values.filter(value=>value!==id):group.maxSelections===1?[id]:[...values,id]};
  });
  const add=()=>{
    if (!options.data||!valid) return;
    const combo=options.data.kind==="combo";
    const selections=Object.entries(selected).flatMap(([groupId,ids])=>ids.map(id=>combo?{groupId,productId:id}:{groupId,optionId:id}));
    onAdd({name:combo?"add_combo_item":"add_modified_item",args:{productId:product.productId,quantity:1,note,[combo?"selections":"modifiers"]:selections}});
  };
  return <div className="modal-backdrop modal-overlay-in"><Dialog className="crud-modal restaurant-chat-options" role="dialog" aria-modal="true" aria-labelledby="chat-options-title" onResponseClose={onClose}>
    <ModalHeader title={product.name} titleId="chat-options-title" onClose={onClose}/>
    <ModalBody>{options.isPending?<Skeleton className="restaurant-chat-options-skeleton"/>:options.isError?<div role="alert"><p>{options.error.message}</p><Button kind="secondary" onClick={()=>void options.refetch()}>Reintentar</Button></div>:<>
      {options.data.detail.groups.length===0&&<p>Puedes agregar este plato sin opciones adicionales.</p>}
      {options.data.detail.groups.map(group=><fieldset key={group.id} className="restaurant-chat-option-group"><legend>{group.name}</legend><p>Elige {Math.max(group.minSelections,group.required?1:0)} a {group.maxSelections}</p>{group.options.map(option=>{
        const id=option.productId??option.id??"";
        return <label key={id}><input type="checkbox" checked={selected[group.id]?.includes(id)??false} disabled={option.available===false||(!(selected[group.id]?.includes(id))&&group.maxSelections>1&&(selected[group.id]?.length??0)>=group.maxSelections)} onChange={()=>toggle(group,id)}/><span>{(option.quantity??1)>1?`${option.quantity} × `:""}{option.name}{option.available===false?" · No disponible":""}</span>{Number(option.surcharge)>0&&<span>+ {currency} {Number(option.surcharge).toFixed(2)}</span>}</label>;
      })}</fieldset>)}
      <label className="restaurant-chat-note">Nota para cocina<Input maxLength={240} value={note} onChange={event=>setNote(event.target.value)} placeholder="Por ejemplo, sin ají"/></label>
    </>}</ModalBody>
    <ModalFooter><Button kind="ghost" onClick={onClose}>Cancelar</Button><Button disabled={!valid||options.isPending} onClick={add}>Agregar al pedido</Button></ModalFooter>
  </Dialog></div>;
}

export function RestaurantChat({qr,scan=""}:{qr:string;scan?:string}) {
  const client=useQueryClient();
  const [text,setText]=useState("");
  const [search,setSearch]=useState("");
  // La carta no se abre sola: el comensal la pide con el atajo «Carta».
  const [showMenu,setShowMenu]=useState(false);
  const [cartPanel,setCartPanel]=useState<{open:boolean;seenConfirmation:string|null}>({open:false,seenConfirmation:null});
  const [cartFollowUp,setCartFollowUp]=useState<{context:string;createdAt:number}|null>(null);
  const [showInfo,setShowInfo]=useState(false);
  // Seguimiento del pedido registrado: se abre con el atajo «Seguir pedido» y consulta solo mientras está a la vista.
  const [showTracking,setShowTracking]=useState(false);
  const [product,setProduct]=useState<ChatProduct|null>(null);
  const [failed,setFailed]=useState<ChatInput|null>(null);
  const [locating,setLocating]=useState(false);
  const [locationError,setLocationError]=useState("");
  const [connectionError,setConnectionError]=useState(false);
  const bottom=useRef<HTMLDivElement>(null);
  const feed=useRef<HTMLDivElement>(null);
  const following=useRef(true);
  const composer=useRef<HTMLInputElement>(null);
  const shownReservation=useRef<string|null>(null);
  const [dismissedReservation,setDismissedReservation]=useState<string|null>(null);
  const session=useQuery({queryKey:["web-chat-session",qr],queryFn:()=>openChat(qr,scan),retry:false,staleTime:Infinity,gcTime:0});
  // Una sesión vencida o un chat que no carga no mantiene abierto el canal. Se lee
  // de la caché porque `chat` se declara después; su cambio vuelve a renderizar.
  const chatFailed=client.getQueryState(["web-chat",qr])?.status==="error";
  useChatEvents(qr,session.isSuccess&&!chatFailed,setConnectionError);
  // Firestore entrega el estado; una desconexión no habilita lecturas periódicas.
  const chat=useQuery({queryKey:["web-chat",qr],queryFn:()=>loadChat(qr),enabled:session.isSuccess,retry:false,refetchInterval:false});
  useQueryEvents("web-chat-menu",qr,chatMenuEventsUrl(qr),session.isSuccess&&Boolean(client.getQueryState(["web-chat-menu",qr])?.dataUpdatedAt));
  const menu=useQuery({queryKey:["web-chat-menu",qr],queryFn:()=>loadChatMenu(qr),enabled:session.isSuccess&&showMenu,retry:false,staleTime:30_000,meta:{liveThrottle:5000},refetchOnWindowFocus:false,refetchInterval:false});
  const send=useMutation({mutationFn:(input:ChatInput)=>sendChatInput(qr,input),onSuccess:()=>{setFailed(null);void refreshQueriesAfterWrite(client,[["web-chat",qr]])},onError:(_error,input)=>setFailed(input)});
  const state=chat.data;
  // Una confirmación nueva abre el resumen completo; cerrar o ir a Carta la reconoce sin repetirla.
  const showCart=cartPanel.open||Boolean(state?.confirmationRef&&state.confirmationRef!==cartPanel.seenConfirmation);
  const setShowCart=(open:boolean)=>setCartPanel({open,seenConfirmation:state?.confirmationRef??null});
  const busy=send.isPending||Boolean(state?.pending)||Boolean(failed)||locating;
  const disabled=busy||!state?.active||Boolean(chat.isError);
  const messages=state?.messages??[];
  const reservationPreview=state?.reservationPreview;
  const showReservation=Boolean(reservationPreview&&reservationPreview.confirmationRef!==dismissedReservation&&!showMenu&&!showCart&&!showTracking);
  const latestMessage=messages.at(-1);
  // La guía del cierre no espera al worker ni se borra cuando llega el recibo
  // del último agregado. Un mensaje del cliente o su siguiente acción la retira.
  const cartContext=JSON.stringify([qr,send.variables?.requestId,messages.findLast(message=>message.role==="user")?.id]);
  const addingItem=Boolean(send.variables?.action?.name.startsWith("add_"))&&(send.isPending||Boolean(state?.pending));
  const hasDraftItems=Boolean(state?.cart.items.length)||addingItem;
  const canGuideCart=Boolean(state?.active)&&!chat.isError&&!failed&&!state?.failed;
  const showCartFollowUp=cartFollowUp?.context===cartContext&&hasDraftItems&&canGuideCart&&!showMenu&&!showCart&&!showTracking&&!showReservation;
  const closeCart=()=>{
    following.current=true;
    setShowCart(false);
    if(hasDraftItems&&canGuideCart)setCartFollowUp({context:cartContext,createdAt:Date.now()/1000});
  };
  const reservationFocusRef=showReservation?reservationPreview?.confirmationRef:latestMessage?.reservation?latestMessage.id:null;
  const currency=state?.orderSummary?.currencySymbol||menu.data?.currencySymbol||"";
  const orderSummary=state?.orderSummary;
  const items=menu.data?.items.filter(item=>!search||`${item.name} ${item.categoryName??""}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()))??[];
  const summaryItems=[...(state?.registeredItems??[]).map(item=>({...item,registered:true})),...(state?.cart.items??[]).map(item=>({...item,registered:false}))];
  const quantity=summaryItems.reduce((sum,item)=>sum+item.quantity,0);
  // En el QR del local, Carta y Mi pedido aparecen solo al elegir delivery o pedido en local (o si ya existe un pedido), no en reserva ni antes de elegir.
  const showOrderShortcuts=state?.mode!=="delivery"||orderSummary?.fulfillment==="delivery"||orderSummary?.fulfillment==="pickup"||quantity>0||Boolean(state?.trackable);
  // En mesa el comensal puede llamar al mozo antes o después de pedir; tras avisar queda confirmado hasta ser atendido.
  const showWaiterShortcut=state?.mode==="table";
  const waiterCalled=Boolean(state?.handoffPending);
  const showBillShortcut=state?.mode==="table"&&state.canRequestBill===true&&state.cart.items.length===0&&!disabled;
  const showLocationShortcut=state?.mode==="delivery"&&orderSummary?.fulfillment==="delivery"&&!state?.trackable;
  const hasShortcuts=showOrderShortcuts||Boolean(state?.trackable)||showWaiterShortcut||showBillShortcut||showLocationShortcut||Boolean(reservationPreview);
  const toggleTracking=()=>{
    const opening=!showTracking||showCart;
    const key=["web-chat-tracking",qr];
    if(opening&&trackingFinished(client.getQueryData<ChatTracking>(key))){
      clearChatTracking(qr);client.removeQueries({queryKey:key,exact:true});
    }
    following.current=true;setShowTracking(opening);setShowCart(false);setShowMenu(false);
  };
  // La foto del plato sale de la carta o de las recomendaciones del chef ya cargadas: el carrito solo trae nombres e importes.
  const menuById=new Map((menu.data?.items??[]).map(item=>[item.productId,item]));
  const recommendedItems=(state?.mode==="table"?state.recommendedItems??[]:[]).map(item=>menuById.get(item.productId)??item).filter(item=>["available","low"].includes(item.status)&&(item.remaining===null||Number(item.remaining)>0));
  const welcomeIndex=messages.findIndex(message=>message.role==="assistant");
  const photos=new Map([...(state?.recommendedItems??[]),...(menu.data?.items??[])].map(item=>[item.productId,item.imageUrl]));
  // Unidades de cada plato ya en el pedido (suma sus variantes): la tarjeta de la carta las muestra sobre la foto.
  const inCart=new Map<string,number>();
  for (const item of state?.cart.items??[]) inCart.set(item.productId,(inCart.get(item.productId)??0)+item.quantity);
  useEffect(()=>{
    const ref=reservationFocusRef;
    if(following.current&&ref&&shownReservation.current!==ref&&feed.current){
      const cards=feed.current.querySelectorAll<HTMLElement>(".chat-reservation");
      const card=cards.item(cards.length-1);
      if(card){
        shownReservation.current=ref;
        feed.current.scrollTop+=card.getBoundingClientRect().top-feed.current.getBoundingClientRect().top-parseFloat(getComputedStyle(feed.current).paddingTop);
        return;
      }
    }
    if (following.current) bottom.current?.scrollIntoView({block:"end"});
  },[messages.length,state?.pending,showMenu,showCart,showTracking,showCartFollowUp,reservationFocusRef]);
  // Armar el pedido no cierra el panel abierto: se agregan varios platos seguidos desde la carta y se quitan desde «Mi pedido».
  const submit=(input:ChatInput,keepPanel=false)=>{following.current=true;setCartFollowUp(null);if(!keepPanel){setShowMenu(false);setShowCart(false);setShowTracking(false)}else if(showCart){setShowCart(true)}send.mutate(input)};
  const act=(action:ChatAction,keepPanel=false)=>submit({requestId:newChatRequestId(),action},keepPanel);
  const add=(item:ChatProduct)=>{
    if (item.isCombo||item.hasModifiers) setProduct(item);
    else act({name:"add_item",args:{productId:item.productId,quantity:1}},true);
  };
  const sendText=()=>{
    if (!text.trim()||disabled) return;
    const input={requestId:newChatRequestId(),text:text.trim()};
    setText("");submit(input);composer.current?.focus();
  };
  const shareLocation=()=>{
    setLocationError("");
    if(!navigator.geolocation){setLocationError("Este navegador no permite compartir la ubicación.");return}
    setLocating(true);
    navigator.geolocation.getCurrentPosition(position=>{
      setLocating(false);
      submit({requestId:newChatRequestId(),location:{latitude:position.coords.latitude,longitude:position.coords.longitude}});
    },()=>{setLocating(false);setLocationError("No pudimos obtener tu ubicación. Revisa el permiso del navegador y vuelve a intentarlo.")},{enableHighAccuracy:true,timeout:15_000,maximumAge:0});
  };
  const error=session.error??chat.error;
  if (!state) return <main className="restaurant-chat-stage"><section className="restaurant-chat-loading" aria-busy={!error}>
    <IconChefHat size={32}/>{error?<><h1>No pudimos abrir el chat</h1><p role="alert">{error.message}</p><button type="button" className="restaurant-chat-primary" onClick={()=>window.location.reload()}>Volver a intentar</button></>:<><h1>Abriendo el chat del restaurante</h1><Skeleton className="restaurant-chat-skeleton restaurant-chat-loading-line"/><Skeleton className="restaurant-chat-skeleton restaurant-chat-loading-line"/><span className="sr-only">Cargando conversación</span></>}
  </section></main>;
  return <main className="restaurant-chat-stage"><section className="restaurant-chat" aria-label={`Chat de ${state.context.organizationName}`}>
    <header className="restaurant-chat-header">
      <div className="restaurant-chat-avatar">{menu.data?.restaurantLogoUrl?<Image src={menu.data.restaurantLogoUrl} alt="" width={40} height={40} unoptimized/>:<IconChefHat size={24}/>}</div>
      <div className="restaurant-chat-heading"><h1>{state.context.organizationName}</h1><p>{state.context.locationName} · {state.mode==="table"?state.context.name:state.mode==="counter"?"Pedido en tienda":orderSummary?.fulfillment==="pickup"?"Pedido en local":orderSummary?.fulfillment==="delivery"?"Delivery":"Pedidos y reservas"}</p></div>
      <button className="restaurant-chat-icon" type="button" aria-label="Información del chat" aria-expanded={showInfo} onClick={()=>setShowInfo(!showInfo)}><IconDotsVertical size={22}/></button>
    </header>
    {showInfo&&<aside className="restaurant-chat-info"><strong>Asistente de {state.context.organizationName}</strong><p>Consulta la carta, arma tu pedido y confírmalo aquí. Tus mensajes se atienden con asistencia de inteligencia artificial. El personal del local revisa tu pedido.</p><p>Las actualizaciones aparecen mientras tengas este chat abierto.</p>{state.mode==="counter"&&<button type="button" onClick={()=>{setShowInfo(false);act({name:"request_human"})}} disabled={disabled}>Solicitar atención del personal</button>}</aside>}
    <div ref={feed} className="restaurant-chat-feed" role="log" aria-label="Conversación" aria-live="polite" aria-relevant="additions" onScroll={()=>{const element=feed.current;if(element)following.current=element.scrollHeight-element.scrollTop-element.clientHeight<100}}>
      <div className="restaurant-chat-date">Hoy</div>
      {messages.map((message,index)=><Fragment key={message.id}><Message message={message} first={messages[index-1]?.role!==message.role}/>{index===welcomeIndex&&recommendedItems.length>0&&<section className="restaurant-chat-chef" aria-label="Recomendaciones del chef">
        <header className="restaurant-chat-chef-head">
          <span className="restaurant-chat-chef-title"><span className="restaurant-chat-chef-mark" aria-hidden="true"><IconChefHat size={16}/></span><span><strong>Recomendaciones del chef</strong><small>Selección de la casa para hoy</small></span></span>
          <button type="button" className="restaurant-chat-chef-more" onClick={()=>{following.current=true;setShowMenu(true);setShowCart(false);setShowTracking(false)}}>Ver carta<IconChevronRight size={16} aria-hidden="true"/></button>
        </header>
        <div className="restaurant-chat-chef-track">{recommendedItems.map(item=>{
          const choose=item.isCombo||item.hasModifiers;
          const added=inCart.get(item.productId)??0;
          const description=plainText(item.description);
          return <article className="restaurant-chat-chef-card" key={item.productId}>
            <div className="restaurant-chat-chef-media">
              {item.imageUrl?<Image src={item.imageUrl} alt={item.name} width={280} height={180} unoptimized/>:<div className="restaurant-chat-food-placeholder"><IconChefHat size={32}/></div>}
              {added>0&&<span key={added} className="restaurant-chat-food-qty"><span className="sr-only">En tu pedido: </span>{added}×</span>}
            </div>
            <div className="restaurant-chat-chef-body">{item.categoryName&&<span className="restaurant-chat-chef-cat">{item.categoryName}</span>}<h3>{item.name}</h3>{description&&<p>{description}</p>}</div>
            <div className="restaurant-chat-chef-foot"><strong>{currency} {Number(item.price).toFixed(2)}</strong><button type="button" className="restaurant-chat-chef-add" disabled={disabled} aria-label={`${choose?"Elegir opciones de":"Agregar"} ${item.name}`} onClick={()=>add(item)}>{choose?<IconAdjustmentsHorizontal size={16}/>:<IconPlus size={16}/>}{choose?"Elegir":"Agregar"}</button></div>
          </article>;
        })}</div>
      </section>}</Fragment>)}
      {showCartFollowUp&&cartFollowUp&&<Message message={{id:"cart-follow-up",role:"assistant",text:"¿Te gustaría agregar algo más o confirmamos tu pedido?",createdAt:cartFollowUp.createdAt}} first={latestMessage?.role!=="assistant"}/>}
      {state.context.serviceType==="delivery"&&state.mode==="delivery"&&!orderSummary?.fulfillment&&!quantity&&!reservationPreview&&!messages.some(message=>message.role==="user")&&<nav className="restaurant-chat-services" aria-label="Servicios del local">
        <button type="button" className="restaurant-chat-service" disabled={disabled} onClick={()=>act({name:"set_fulfillment",args:{type:"delivery"}})}>
          <span className="restaurant-chat-service-icon" aria-hidden="true"><IconMoped size={20}/></span>
          <span className="restaurant-chat-service-copy"><strong>Delivery</strong><small>Te lo llevamos a tu dirección</small></span>
          <IconChevronRight className="restaurant-chat-service-arrow" size={18} aria-hidden="true"/>
        </button>
        <button type="button" className="restaurant-chat-service" disabled={disabled} onClick={()=>submit({requestId:newChatRequestId(),text:"Reservar"})}>
          <span className="restaurant-chat-service-icon" aria-hidden="true"><IconCalendarEvent size={20}/></span>
          <span className="restaurant-chat-service-copy"><strong>Reserva</strong><small>Elige fecha, hora y personas</small></span>
          <IconChevronRight className="restaurant-chat-service-arrow" size={18} aria-hidden="true"/>
        </button>
        <button type="button" className="restaurant-chat-service" disabled={disabled} onClick={()=>act({name:"set_fulfillment",args:{type:"pickup"}})}>
          <span className="restaurant-chat-service-icon" aria-hidden="true"><IconBuildingStore size={20}/></span>
          <span className="restaurant-chat-service-copy"><strong>Pedido en local</strong><small>Pide aquí y acércate a caja para pagar</small></span>
          <IconChevronRight className="restaurant-chat-service-arrow" size={18} aria-hidden="true"/>
        </button>
      </nav>}
      {!messages.length&&!state.pending&&<p className="restaurant-chat-system">Escríbenos o elige un plato de la carta para empezar.</p>}
      {state.pending&&!connectionError&&<div className="restaurant-chat-typing" role="status"><span className="sr-only">El restaurante está respondiendo</span><span className="restaurant-chat-dot" aria-hidden="true"/><span className="restaurant-chat-dot" aria-hidden="true"/><span className="restaurant-chat-dot" aria-hidden="true"/></div>}
      {state.failed&&<p className="restaurant-chat-system" role="alert">No pudimos procesar un mensaje. Revisa tu pedido antes de volver a enviarlo.</p>}
      {showReservation&&reservationPreview&&<ReservationCard preview reservation={reservationPreview.details} automatic={reservationPreview.autoConfirm} busy={disabled} onClose={()=>setDismissedReservation(reservationPreview.confirmationRef)} onModify={()=>submit({requestId:newChatRequestId(),text:"Cambiar reserva"})} onConfirm={()=>act({name:"confirm_reservation",confirmation_ref:reservationPreview.confirmationRef})}/>}
      {showMenu&&!showCart&&<section className="restaurant-chat-menu" aria-label="Carta del restaurante">
        <div className="restaurant-chat-section-heading"><h2>Carta</h2><button className="restaurant-chat-icon" type="button" aria-label="Ocultar carta" onClick={()=>setShowMenu(false)}><IconX size={20}/></button></div>
        <Input aria-label="Buscar platos" placeholder="Buscar un plato o categoría" value={search} onChange={event=>setSearch(event.target.value)}/>
        {menu.isPending?<div className="restaurant-chat-foods"><Skeleton className="restaurant-chat-skeleton restaurant-chat-food-skeleton"/><Skeleton className="restaurant-chat-skeleton restaurant-chat-food-skeleton"/></div>:menu.isError?<div className="restaurant-chat-system" role="alert"><p>{menu.error.message}</p><button type="button" onClick={()=>void menu.refetch()}>Volver a cargar la carta</button></div>:items.length===0?<p className="restaurant-chat-system">{search?"No encontramos platos con ese nombre.":"La carta de este local todavía no tiene platos disponibles."}</p>:<div className="restaurant-chat-foods">{items.map(item=>{
          const available=["available","low"].includes(item.status)&&(item.remaining===null||Number(item.remaining)>0);
          const choose=item.isCombo||item.hasModifiers;
          const added=inCart.get(item.productId)??0;
          return <article className={`restaurant-chat-food${available?"":" is-unavailable"}`} key={item.productId}>
            <div className="restaurant-chat-food-media">
              {item.imageUrl?<Image src={item.imageUrl} alt={item.name} width={320} height={220} unoptimized/>:<div className="restaurant-chat-food-placeholder"><IconChefHat size={40}/><span>Sin foto</span></div>}
              {item.recommended&&<span className="restaurant-chat-food-badge">Recomendado</span>}
              {/* La clave cambia con la cantidad: la insignia se vuelve a montar y confirma cada «Agregar» con un pequeño rebote. */}
              {added>0&&<span key={added} className="restaurant-chat-food-qty"><span className="sr-only">En tu pedido: </span>{added}×</span>}
            </div>
            <div className="restaurant-chat-food-copy">{item.categoryName&&<span>{item.categoryName}</span>}<h3>{item.name}</h3>{plainText(item.description)&&<p>{plainText(item.description)}</p>}</div>
            <div className="restaurant-chat-food-foot"><strong>{currency} {Number(item.price).toFixed(2)}</strong>{available?<button type="button" className="restaurant-chat-add" disabled={disabled} aria-label={`${choose?"Elegir opciones de":"Agregar"} ${item.name}`} onClick={()=>add(item)}>{choose?<IconAdjustmentsHorizontal size={18}/>:<IconPlus size={18}/>}{choose?"Elegir":"Agregar"}</button>:<span className="restaurant-chat-food-out">No disponible</span>}</div>
          </article>;
        })}</div>}
      </section>}
      {showCart&&<section className="restaurant-chat-cart" aria-label="Resumen de tu pedido">
        <div className="restaurant-chat-section-heading"><h2>Tu pedido{quantity>0&&<span className="restaurant-chat-cart-count">{quantity} {quantity===1?"producto":"productos"}</span>}</h2><button className="restaurant-chat-icon" type="button" aria-label="Ocultar pedido" onClick={closeCart}><IconX size={20}/></button></div>
        {!summaryItems.length?<div className="restaurant-chat-cart-empty"><IconShoppingBag size={32}/><strong>Tu pedido está vacío</strong><p>Elige algo de la carta para empezar.</p><button type="button" className="restaurant-chat-primary" onClick={()=>{following.current=true;setShowCart(false);setShowMenu(true)}}>Ver la carta</button></div>:<>
          {orderSummary?.addingToOrder&&<p className="restaurant-chat-cart-hint">Los nuevos productos se agregarán a tu pedido actual.</p>}
          <ul>{summaryItems.map((item,index)=>{
            const photo=photos.get(item.productId);
            const options=[...item.modifiers,...item.selections];
            return <li key={`${item.productId}-${index}`} className="restaurant-chat-cart-item">
              <div className="restaurant-chat-cart-thumb">{photo?<Image src={photo} alt="" width={56} height={56} unoptimized/>:<IconChefHat size={24}/>}<span className="restaurant-chat-cart-qty"><span className="sr-only">Cantidad: </span>{item.quantity}×</span></div>
              <div className="restaurant-chat-cart-body"><strong>{item.name}</strong>{orderSummary?.addingToOrder&&<small>{item.registered?"Ya registrado":"Por agregar"}</small>}{options.length>0&&<div className="restaurant-chat-cart-options">{options.map((option,i)=><span key={i}>{option.name}</span>)}</div>}{item.note&&<p className="restaurant-chat-cart-note"><IconNote size={14}/>{item.note}</p>}{item.quantity>1&&<small>{currency} {item.unitPrice} c/u</small>}</div>
              <div className="restaurant-chat-cart-side"><span>{currency} {item.lineTotal}</span>{!item.registered&&<button className="restaurant-chat-icon" type="button" disabled={disabled} aria-label={`Quitar ${item.name} y sus variantes`} onClick={()=>act({name:"remove_item",args:{productId:item.productId}},true)}><IconTrash size={20}/></button>}</div>
            </li>;
          })}</ul>
          <div className="restaurant-chat-totals">
            {state.mode==="delivery"?<>
              <div className="restaurant-chat-amount"><span>Subtotal</span><span>{currency} {orderSummary?.subtotal??state.cart.total}</span></div>
              {orderSummary?.fulfillment!=="pickup"&&<div className="restaurant-chat-amount"><span>Delivery</span><span>{orderSummary?.deliveryFee!=null?`${currency} ${orderSummary.deliveryFee}`:"Pendiente de cotizar"}</span></div>}
              <div className="restaurant-chat-total"><span>Total</span><strong>{orderSummary?.total!=null?`${currency} ${orderSummary.total}`:"Por calcular"}</strong></div>
            </>:<div className="restaurant-chat-total"><span>Total</span><strong>{currency} {state.cart.total}</strong></div>}
          </div>
          {state.confirmationRef
            ?<><p className="restaurant-chat-cart-hint">{state.context.locationPhone?.trim()?`Una vez enviado, cualquier cambio o cancelación se coordina con el local al ${state.context.locationPhone.trim()}.`:"Una vez enviado, cualquier cambio o cancelación se coordina con el personal del local."}</p><button type="button" className="restaurant-chat-primary" disabled={disabled||(state.mode==="delivery"&&orderSummary?.total==null)} onClick={()=>act({name:"confirm_order",confirmation_ref:state.confirmationRef!})}>Confirmar pedido</button></>
            :state.cart.items.length>0&&<button type="button" className="restaurant-chat-primary" disabled={disabled} onClick={()=>act({name:"prepare_confirmation"})}>Revisar pedido</button>}
        </>}
      </section>}
      {showTracking&&!showCart&&state.trackable&&<OrderTracking qr={qr} onClose={()=>setShowTracking(false)}/>}
      <div ref={bottom}/>
    </div>
    {error&&<p className="restaurant-chat-alert" role="alert">{error.message} <button type="button" onClick={()=>void chat.refetch()}>Reintentar</button></p>}
    {connectionError&&!error&&state.active&&<p className="restaurant-chat-alert" role="alert">No podemos recibir respuestas en vivo. Tus mensajes están guardados.<button type="button" disabled={chat.isFetching} onClick={()=>void chat.refetch()}>{chat.isFetching?"Actualizando…":"Actualizar conversación"}</button></p>}
    {!state.active&&<p className="restaurant-chat-alert" role="alert">{state.expired?"Tu sesión terminó. Vuelve a escanear el QR para continuar.":"El canal cambió. Vuelve a escanear el QR para continuar."}</p>}
    {locationError&&<p className="restaurant-chat-alert" role="alert">{locationError}</p>}
    {failed&&<div className="restaurant-chat-alert" role="alert"><span>No se pudo enviar. Puedes reintentar el mismo mensaje sin duplicarlo.</span><button type="button" disabled={send.isPending} onClick={()=>send.mutate(failed)}>Reintentar envío</button></div>}
    {hasShortcuts&&<nav className="restaurant-chat-shortcuts" aria-label="Acciones del chat">{showOrderShortcuts&&<><button type="button" aria-expanded={showMenu&&!showCart} onClick={()=>{following.current=true;setShowMenu(!showMenu||showCart);setShowCart(false);setShowTracking(false)}}><IconToolsKitchen2 size={16}/>Carta</button><button type="button" aria-expanded={showCart} onClick={()=>{if(showCart)closeCart();else{following.current=true;setShowCart(true)}setShowMenu(false);setShowTracking(false)}}><IconShoppingBag size={16}/>Mi pedido{quantity>0&&<span>{quantity}</span>}</button></>}{showWaiterShortcut&&<button type="button" className={waiterCalled?"is-notified":undefined} disabled={disabled||waiterCalled} aria-label={waiterCalled?"Mozo avisado, espera un momento":"Llamar mozo"} onClick={()=>act({name:"request_human"})}>{waiterCalled?<><IconCheck size={16}/>Mozo avisado</>:<><IconHandStop size={16}/>Llamar mozo</>}</button>}{state.trackable&&<button type="button" aria-expanded={showTracking&&!showCart} onClick={toggleTracking}><IconRoute size={16}/>Seguir pedido</button>}{showBillShortcut&&<button type="button" onClick={()=>act({name:"request_bill"})}><IconReceipt size={16}/>Pedir cuenta</button>}{/* Con el pedido registrado la entrega ya está fija: «Seguir pedido» toma el lugar de «Ubicación». */}{showLocationShortcut&&<button type="button" disabled={disabled} aria-label={locating?"Obteniendo tu ubicación":"Compartir ubicación"} onClick={shareLocation}><IconMapPin size={16}/>{locating?"Ubicando…":"Ubicación"}</button>}{reservationPreview&&<button type="button" aria-expanded={showReservation} onClick={()=>{following.current=true;shownReservation.current=null;setDismissedReservation(showReservation?reservationPreview.confirmationRef:null);setShowMenu(false);setShowCart(false);setShowTracking(false)}}><IconCalendarCheck size={16}/>Mi reserva</button>}</nav>}
    <form className="restaurant-chat-composer" onSubmit={event=>{event.preventDefault();sendText()}}>
      <Input ref={composer} aria-label="Escribe un mensaje" placeholder="Escribe un mensaje" value={text} onChange={event=>setText(event.target.value)} maxLength={2000} disabled={!state.active} autoComplete="off"/>
      <button type="submit" className="restaurant-chat-send" aria-label="Enviar mensaje" disabled={disabled||!text.trim()}><IconSend2 size={24}/></button>
    </form>
  </section>{product&&<OptionsEditor qr={qr} product={product} currency={currency} onClose={()=>setProduct(null)} onAdd={action=>{setProduct(null);act(action,true)}}/>}</main>;
}
