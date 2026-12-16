import {clearLiveResponses,readLiveResponse,rememberLiveResponse} from "@/shared/live/live-responses";
import {resetSessionExpiration} from "./expire-session";

export type SessionContextResponse={
  user:{id:string;name:string;platformAdmin:boolean};
  organization:{id:string;name:string};
  location:{id:string;name:string;country:string;timezone:string};
  modules:Record<string,boolean>;
  menuAccess:string[];
  permissions:string[];
  setupRequired:boolean;
	/** Capacidad temporal del turno; no modifica los permisos del rol. */
	cashCollection?:boolean;
};

export async function loadSessionContext():Promise<SessionContextResponse>{
  const cached=readLiveResponse("/api/admin/context");
  if(cached){if(cached.status!==200)throw new Error(`context_${cached.status}`);return cached.payload as SessionContextResponse}
  const response=await fetch("/api/admin/context",{headers:{"X-Fudia-Live":"1"}});
  if(!response.ok)throw new Error(`context_${response.status}`);
  resetSessionExpiration?.();
  const data=await response.json(),newer=rememberLiveResponse("/api/admin/context",response.headers,data);
  if(newer){if(newer.status!==200)throw new Error(`context_${newer.status}`);return newer.payload as SessionContextResponse}return data;
}

export async function deleteSession(){
  clearLiveResponses();
  // El BFF limita la revocación remota; aquí solo se evita esperar sin fin si la red cae.
  const response=await fetch("/api/session",{method:"DELETE",signal:AbortSignal.timeout(5000)});
  if(!response.ok&&response.status!==204)throw new Error(`session_${response.status}`);
}
