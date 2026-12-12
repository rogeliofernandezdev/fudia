type ConnectionStatus={label:string;tone:"gray"|"orange"|"red"|"green";detail:string};

/** Browser reachability, last API failure and live transport are separate facts. */
export function connectionStatus({online,connected,apiError=false,accessError}:{online:boolean;connected:boolean;apiError?:boolean;accessError?:"expired"|"forbidden"}):ConnectionStatus{
 if(!online)return {label:"Sin conexión",tone:"gray",detail:"El navegador está sin conexión. Se muestran los últimos datos recibidos."};
 if(accessError)return {label:accessError==="expired"?"Sesión vencida":"Sin acceso",tone:"red",detail:"Vuelve a iniciar sesión o solicita acceso para recibir actualizaciones. No se reintenta una autorización rechazada."};
 if(apiError)return {label:"Error de consulta",tone:"red",detail:"La última consulta al servidor falló. El canal de actualizaciones puede seguir conectado."};
 if(!connected)return {label:"Reconectando",tone:"orange",detail:"No recibimos cambios en vivo. Los datos pueden estar desactualizados; las acciones se validan al enviarlas al servidor."};
 return {label:"En vivo",tone:"green",detail:"El canal de actualizaciones está conectado. Cada operación sigue confirmándose en el servidor."};
}
