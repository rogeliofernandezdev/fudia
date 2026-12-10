"use client";
import "./styles/account-menu.css";
import "./styles/navigation-state.css";
import "./styles/shell.css";
import Link from "next/link";
import {usePathname,useRouter} from "next/navigation";
import {useEffect,useRef,useState} from "react";
import {useQueryClient} from "@tanstack/react-query";
import {FullScreenLoader} from "@/design-system";
import {Icon} from "@/design-system/icons";
import {Logo} from "@/design-system/logo";
import {useSession} from "@/providers/session-context";
import {ContextSwitcher} from "@/modules/context";
import {useCurrentProfile} from "@/modules/identity";
import {NotificationBell} from "@/modules/notifications";
import {pageRoutes} from "@/shared/routing/page-routes";
import {deleteSession} from "@/shared/session/session-api";
import {beginSignOut} from "@/shared/session/expire-session";
import {broadcastSessionChange} from "@/shared/session/session-events";
import {accessibleLandingRedirect,canOpenNavigationItem,firstAccessibleRoute,moduleIsActive,navigationItemForPath,visibleNavigation} from "./navigation";
import {AdminSessionError} from "./admin-session-error";
import {NavigationSearch} from "./navigation-search";
import {AccountRole} from "./account-role";

export function AdminShell({children}:{children:React.ReactNode}){
 const path=usePathname();const router=useRouter();const queryClient=useQueryClient();const{user,organization,location,modules,menuAccess,permissions,cashCollection,isLoading,isError,isUnauthorized}=useSession();const[menuOpen,setMenuOpen]=useState(false);const[collapsed,setCollapsed]=useState(false);const[accountOpen,setAccountOpen]=useState(false);const[signingOut,setSigningOut]=useState(false);const accountRef=useRef<HTMLDivElement>(null);const navRef=useRef<HTMLElement>(null);
 const isPlatformAdmin=Boolean(user?.platformAdmin);
 const profile=useCurrentProfile();
 const roleProps={roleNames:profile.data?.roleNames,platformAdmin:isPlatformAdmin,loading:profile.isLoading,error:profile.isError?profile.error.message:undefined};
 const navigationContext=user&&modules?{user,modules,menuAccess,permissions,cashCollection}:null;
 const visibleGroups=navigationContext?visibleNavigation(navigationContext):[];
 const homeHref=navigationContext?firstAccessibleRoute(navigationContext):pageRoutes.noAccess;
 const currentItem=navigationItemForPath(path);
 const canOpenRoute=(href:string)=>{const item=navigationItemForPath(href);return Boolean(item&&navigationContext&&canOpenNavigationItem(item,navigationContext))};
 const blockReason=isPlatformAdmin?null:!currentItem?null:currentItem.platformAdminOnly?"platform":!modules||!moduleIsActive(modules,currentItem.module)?"module":navigationContext&&!canOpenNavigationItem(currentItem,navigationContext)?"role":null;
 const sessionReady=!isLoading&&!isError&&!isUnauthorized&&Boolean(user&&location&&modules&&menuAccess);
 const landingRedirect=sessionReady&&navigationContext?accessibleLandingRedirect(path,navigationContext):null;
 useEffect(()=>{if(landingRedirect)router.replace(landingRedirect)},[landingRedirect,router]);
 // Una sola navegación sin recarga: la caché se vacía al desmontar el panel, no antes (evita el 401 en cadena).
 const leaving=useRef(false);
 useEffect(()=>()=>{if(leaving.current)queryClient.clear()},[queryClient]);
 async function logout(){if(signingOut)return;setSigningOut(true);leaving.current=true;beginSignOut();try{await deleteSession()}catch{/* La cookie se borra en el BFF aunque la revocación remota falle. */}finally{broadcastSessionChange("signed-out");router.replace(pageRoutes.login)}}
 useEffect(()=>{if(!menuOpen)return;const previous=document.body.style.overflow;document.body.style.overflow="hidden";const close=(event:KeyboardEvent)=>{if(event.key==="Escape")setMenuOpen(false)};document.addEventListener("keydown",close);return()=>{document.body.style.overflow=previous;document.removeEventListener("keydown",close)}},[menuOpen]);
 useEffect(()=>{if(!accountOpen)return;const close=(event:MouseEvent)=>{if(!accountRef.current?.contains(event.target as Node))setAccountOpen(false)};const escape=(event:KeyboardEvent)=>{if(event.key==="Escape")setAccountOpen(false)};document.addEventListener("mousedown",close);document.addEventListener("keydown",escape);return()=>{document.removeEventListener("mousedown",close);document.removeEventListener("keydown",escape)}},[accountOpen]);
 useEffect(()=>{
  if(!sessionReady)return;
  const nav=navRef.current;
  const active=nav?.querySelector<HTMLElement>('a[aria-current="page"]');
  if(!nav||!active)return;
  const navRect=nav.getBoundingClientRect();
  const itemRect=active.getBoundingClientRect();
  if(navRect.height<=0)return;
  const margin=16;
  if(itemRect.top<navRect.top+margin||itemRect.bottom>navRect.bottom-margin){
   const top=nav.scrollTop+(itemRect.top-navRect.top)-(navRect.height-itemRect.height)/2;
   nav.scrollTo({top:Math.max(0,top),behavior:"auto"});
  }
 },[sessionReady,currentItem?.href,menuOpen,collapsed]);
 if(isUnauthorized)return <FullScreenLoader label="Tu sesión finalizó"/>;
 if(isError)return <AdminSessionError fullPage icon="alert" eyebrow="SESIÓN NO DISPONIBLE" title="No pudimos cargar tu sesión" description="Comprueba tu conexión e inténtalo nuevamente. Si el problema continúa, vuelve al inicio de sesión."><button className="admin-session-error-primary" type="button" onClick={()=>window.location.reload()}><Icon name="refresh" size={18}/>Reintentar</button><button className="admin-session-error-secondary" type="button" disabled={signingOut} onClick={()=>void logout()}><Icon name="logout" size={18}/>{signingOut?"Cerrando sesión…":"Volver al inicio de sesión"}</button></AdminSessionError>;
 if(isLoading||!user||!location||!modules||!menuAccess)return <FullScreenLoader label="Preparando tu espacio"/>;
 if(landingRedirect)return <FullScreenLoader label="Abriendo tu espacio"/>;
 return <div className="admin-shell" data-sidebar={collapsed?"collapsed":"expanded"}>
  {menuOpen&&<button className="sidebar-scrim" aria-label="Cerrar navegación" onClick={()=>setMenuOpen(false)}/>} 
  <aside className={`sidebar${menuOpen?" open":""}`} aria-label="Navegación principal"><div className="sidebar-brand"><Link href={homeHref} onClick={()=>setMenuOpen(false)}><Logo/></Link><button className="sidebar-close" onClick={()=>setMenuOpen(false)} aria-label="Cerrar navegación"><Icon name="close"/></button></div><nav ref={navRef}>{visibleGroups.map(group=><section key={group.label}><small>{group.label}</small>{group.items.map(item=><Link key={item.href} href={item.href} onClick={()=>setMenuOpen(false)} className={currentItem?.href===item.href?"active":""} aria-current={currentItem?.href===item.href?"page":undefined} aria-label={item.name} title={item.name}><span className="nav-icon"><Icon name={item.icon}/></span><span>{item.name}</span></Link>)}</section>)}</nav></aside>
  <main><header className="topbar"><div className="topbar-identity"><button className="mobile-nav" onClick={()=>setMenuOpen(true)} aria-label="Abrir navegación" aria-expanded={menuOpen}><Icon name="menu"/></button><button className="sidebar-toggle" type="button" onClick={()=>setCollapsed(value=>!value)} aria-label={collapsed?"Expandir navegación":"Contraer navegación"} aria-expanded={!collapsed}><Icon name="menu"/></button>{organization&&<div className="topbar-company" title={organization.name} aria-label={`Empresa: ${organization.name}`}>{organization.name}</div>}</div><NavigationSearch groups={visibleGroups}/><div className="context"><NotificationBell canOpen={canOpenRoute}/><ContextSwitcher/>{user?.platformAdmin&&<Link href={pageRoutes.platformOnboarding} className="platform-link"><Icon name="plus" size={16}/>Nueva empresa</Link>}<div className="account-menu" ref={accountRef}><button className="account-trigger" type="button" aria-label={`Abrir opciones de ${user?.name??"usuario"}`} aria-haspopup="menu" aria-expanded={accountOpen} onClick={()=>{setAccountOpen(value=>!value)}}><span className="account-avatar">{(user?.name??"U").slice(0,2).toUpperCase()}</span><span className="account-trigger-copy"><b>{user?.name??"Usuario"}</b><AccountRole {...roleProps}/></span><Icon name="chevron" size={16}/></button>{accountOpen&&<section className="account-popover" role="menu"><header><span className="account-avatar">{(user?.name??"U").slice(0,2).toUpperCase()}</span><span><b>{user?.name??"Usuario"}</b><AccountRole {...roleProps}/></span></header>{profile.isError&&!isPlatformAdmin&&<button className="account-role-retry" type="button" role="menuitem" onClick={()=>void profile.refetch()}><Icon name="refresh" size={16}/>Reintentar rol</button>}<nav><Link href={pageRoutes.profileSettings} role="menuitem" onClick={()=>setAccountOpen(false)}><Icon name="users" size={18}/><span><b>Mi perfil y seguridad</b><small>Datos personales y contraseña</small></span><Icon name="chevron" size={14}/></Link></nav><button className="account-logout" type="button" role="menuitem" disabled={signingOut} onClick={logout}><Icon name="logout" size={18}/><span>{signingOut?"Cerrando sesión…":"Cerrar sesión"}</span>{signingOut&&<i aria-hidden="true"/>}</button></section>}</div></div></header><div className="content">{!blockReason?children:<AdminSessionError icon="lock" title={blockReason==="module"?"Módulo no contratado":blockReason==="platform"?"Acceso de plataforma":"Acceso no habilitado"} description={blockReason==="module"?`Este módulo no está habilitado para ${organization?.name??"tu empresa"}. Contacta a tu proveedor para activarlo.`:blockReason==="platform"?"Esta opción es exclusiva del administrador de la plataforma.":"Tu rol no incluye esta opción del sistema."}><button className="admin-session-error-primary" type="button" onClick={()=>router.push(homeHref)}><Icon name="grid" size={16}/>Ir al inicio</button></AdminSessionError>}</div></main>
 </div>;
}
