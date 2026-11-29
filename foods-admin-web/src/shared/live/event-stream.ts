/**
 * Ciclo de vida común de los canales en vivo (panel y chat público):
 *
 * - una sola conexión `EventSource` por llamada; `close()` la cierra junto con
 *   sus temporizadores y escuchas de ventana, sin dejar nada vivo;
 * - un error del servidor (503, 403, 410) deja EventSource cerrado: se reintenta
 *   con espera creciente (5 → 60 s) y variación aleatoria de ±25 %, para que
 *   todas las pestañas no reconecten a la vez tras reiniciar la API;
 * - el servidor envía `event: ping` cada 20–25 s. Recibido el primero, si pasan
 *   `STALE_MS` sin ningún evento la conexión se da por muerta (equipo suspendido,
 *   cambio de red, TCP medio abierto) y se abre otra. Un servidor que solo envía
 *   comentarios nunca arma esta vigilancia;
 * - recuperar la red o volver a la pestaña tras más de `RESUME_MS` oculta abre
 *   una conexión nueva en vez de confiar en la anterior;
 * - `onConnected` solo se llama cuando el estado cambia. Quien lo usa vuelve a
 *   leer por HTTP en cada cambio: el canal no tiene repetición de eventos y la
 *   entrega no es exactamente una vez.
 */
export const RETRY_MIN_MS=5_000;
export const RETRY_MAX_MS=60_000;
export const STALE_MS=70_000;
export const RESUME_MS=60_000;

export type EventStreamOptions={
  /** Eventos con nombre que interesan al llamador (además de `ready` y `ping`). */
  events:Record<string,(data:string)=>void>;
  /** Eventos que terminan el canal sin reintento (p. ej., sesión vencida). */
  terminal?:readonly string[];
  onConnected:(connected:boolean)=>void;
};

/** Espera con variación de ±25 % alrededor de `wait`. */
export function jittered(wait:number,random:()=>number=Math.random){
  return Math.round(wait*(0.75+random()*0.5));
}

export function openEventStream(url:string,options:EventStreamOptions):()=>void{
  let source:EventSource|null=null;
  let retry:ReturnType<typeof setTimeout>|undefined;
  let stale:ReturnType<typeof setTimeout>|undefined;
  let wait=RETRY_MIN_MS;
  let disposed=false;
  let connected=false;
  let heartbeat=false;
  let hiddenAt=0;
  const win=typeof window!=="undefined"?window:undefined;
  const doc=typeof document!=="undefined"?document:undefined;

  const mark=(value:boolean)=>{
    if(value===connected)return;
    connected=value;
    options.onConnected(value);
  };
  const clearTimers=()=>{
    if(retry)clearTimeout(retry);
    if(stale)clearTimeout(stale);
    retry=stale=undefined;
  };
  const drop=()=>{
    if(source){source.close();source=null}
    clearTimers();
  };
  const alive=()=>{
    if(!heartbeat)return;
    if(stale)clearTimeout(stale);
    stale=setTimeout(()=>{if(!disposed){drop();mark(false);connect()}},STALE_MS);
  };
  const schedule=()=>{
    if(disposed)return;
    retry=setTimeout(connect,jittered(wait));
    wait=Math.min(wait*2,RETRY_MAX_MS);
  };
  function connect(){
    if(disposed)return;
    drop();
    heartbeat=false;
    const current=new EventSource(url);
    source=current;
    current.addEventListener("ready",()=>{wait=RETRY_MIN_MS;mark(true);alive()});
    current.addEventListener("ping",()=>{heartbeat=true;alive()});
    for(const [name,handler] of Object.entries(options.events)){
      current.addEventListener(name,event=>{alive();handler(String((event as MessageEvent).data??""))});
    }
    for(const name of options.terminal??[]){
      current.addEventListener(name,()=>{stop();mark(false)});
    }
    current.onerror=()=>{
      if(source!==current)return;
      // Un corte o el cierre periódico del servidor deja EventSource reconectando
      // solo (CONNECTING); un error HTTP lo deja cerrado y se reintenta aquí.
      if(current.readyState===EventSource.CONNECTING){mark(false);return}
      drop();
      mark(false);
      schedule();
    };
  }
  const resume=()=>{
    if(disposed)return;
    wait=RETRY_MIN_MS;
    mark(false);
    connect();
  };
  const onOnline=()=>resume();
  const onVisibility=()=>{
    if(!doc)return;
    if(doc.hidden){hiddenAt=Date.now();return}
    if(hiddenAt&&Date.now()-hiddenAt>RESUME_MS)resume();
    hiddenAt=0;
  };
  function stop(){
    disposed=true;
    drop();
    win?.removeEventListener("online",onOnline);
    doc?.removeEventListener("visibilitychange",onVisibility);
  }

  win?.addEventListener("online",onOnline);
  doc?.addEventListener("visibilitychange",onVisibility);
  connect();
  // Al cerrar no se avisa `onConnected`: quien desmonta (logout, cambio de local
  // o de QR) reinicia su propio estado sin disparar relecturas.
  return stop;
}
