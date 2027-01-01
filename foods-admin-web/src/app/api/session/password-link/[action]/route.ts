import {NextRequest,NextResponse} from "next/server";
import {clientAddressHeaders} from "@/shared/session/client-address";

const cacheHeaders={"Cache-Control":"no-store"};

export async function POST(request:NextRequest,{params}:{params:Promise<{action:string}>}){
  const {action}=await params;
  if(action!=="request"&&action!=="confirm")return new NextResponse(null,{status:404,headers:cacheHeaders});
  try{
    const endpoint=action==="request"?"/v1/auth/password-links":"/v1/auth/password-links/confirm";
    const api=process.env.FOODS_API_URL??"http://localhost:8080";
    const response=await fetch(`${api}${endpoint}`,{
      method:"POST",
      headers:{"Content-Type":"application/json",...clientAddressHeaders(request)},
      body:await request.text(),
      cache:"no-store",
      signal:AbortSignal.timeout(10000),
    });
    const headers=new Headers(cacheHeaders);
    const retryAfter=response.headers.get("retry-after");
    if(retryAfter)headers.set("Retry-After",retryAfter);
    if(response.ok)return new NextResponse(null,{status:response.status,headers});
    headers.set("Content-Type","application/json");
    return new NextResponse(await response.text(),{status:response.status,headers});
  }catch{
    return NextResponse.json({message:"No pudimos procesar la solicitud. Intenta nuevamente."},{status:503,headers:cacheHeaders});
  }
}
