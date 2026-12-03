import type {ReactNode} from "react";
import {IconTile,type IconName,type IconTileTone} from "@/design-system";

/** Panel de Mi restaurante: cabecera teñida con su familia semántica, icono vivo (blanco + color vivo), título y subtítulo opcional. */
export function OrganizationPanel({icon,tone="primary",appearance="vivid",title,subtitle,aside,className="",children}:{icon:IconName;tone?:IconTileTone;appearance?:"soft"|"vivid";title:string;subtitle?:string;aside?:ReactNode;className?:string;children:ReactNode}){
 return <section className={`panel organization-panel tone-${tone} ${className}`.trim()}>
  <header className="organization-panel-header">
   <div className="organization-panel-title">
    <IconTile name={icon} tone={tone} appearance={appearance} size="md"/>
    <div><h2>{title}</h2>{subtitle&&<p>{subtitle}</p>}</div>
   </div>
   {aside}
  </header>
  <div className="organization-panel-body">{children}</div>
 </section>;
}
