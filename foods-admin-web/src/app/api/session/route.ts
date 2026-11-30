import {NextRequest,NextResponse} from "next/server";

const apiUrl=()=>process.env.FOODS_API_URL??"http://localhost:8080";

// El API limita el login también por dirección del navegador. Detrás de este BFF
// solo vería la salida del servidor, así que se la pasa con la clave compartida
// (secreto de servidor, nunca NEXT_PUBLIC). En Cloud Run el último valor de
// X-Forwarded-For lo agrega el Google Front End; lo anterior lo escribe el cliente.
function clientAddressHeaders(request:NextRequest):Record<string,string>{
  const key=process.env.FOODS_PROXY_CLIENT_IP_KEY?.trim();
  const hops=(request.headers.get("x-forwarded-for")??"").split(",").map(value=>value.trim()).filter(Boolean);
  const address=hops.at(-1);
  if(!key||key.length<32||!address||address.length>64)return {};
  return {"X-Fudia-Client-IP":address,"X-Fudia-Proxy-Key":key};
}

export async function POST(request:NextRequest){
  const api=apiUrl();
  const cookie=request.headers.get("cookie")??"";
  if(request.cookies.get("foods_session")?.value){
    try{
      const current=await fetch(`${api}/v1/admin/context`,{headers:{Accept:"application/json",cookie},cache:"no-store"});
      if(current.ok){
        const context=await current.json() as {user?:{name?:string}};
        return NextResponse.json({code:"session_already_active",message:"Ya existe una sesión activa en este navegador.",userName:context.user?.name??"Usuario"},{status:409});
      }
      if(current.status===403)return NextResponse.json({code:"session_already_active",message:"Ya existe una sesión activa en este navegador.",userName:"Usuario"},{status:409});
      if(current.status!==401)return NextResponse.json({code:"session_validation_failed",message:"No pudimos validar la sesión actual. Intenta nuevamente."},{status:503});
    }catch{
      return NextResponse.json({code:"session_validation_failed",message:"No pudimos validar la sesión actual. Intenta nuevamente."},{status:503});
    }
  }

  const response=await fetch(`${api}/v1/auth/login`,{method:"POST",headers:{"Content-Type":"application/json",...clientAddressHeaders(request)},body:await request.text(),cache:"no-store"});
  const next=new NextResponse(await response.text(),{status:response.status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
  const responseCookie=response.headers.get("set-cookie");
  if(responseCookie)next.headers.set("set-cookie",responseCookie);
  return next;
}

export async function DELETE(request:NextRequest){
  const cookie=request.headers.get("cookie")??"";
  // scope=local: el backend ya respondió 401, así que no hay sesión remota que revocar.
  const localOnly=request.nextUrl.searchParams.get("scope")==="local";
  // La revocación remota tiene un tope: la cookie se borra igual y el cierre no queda esperando a un backend lento.
  if(!localOnly&&cookie)try{await fetch(`${apiUrl()}/v1/auth/logout`,{method:"POST",headers:{"Content-Type":"application/json",cookie},cache:"no-store",signal:AbortSignal.timeout(3000)})}catch{}
  const next=new NextResponse(null,{status:204});
  next.headers.set("set-cookie","foods_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax");
  return next;
}
