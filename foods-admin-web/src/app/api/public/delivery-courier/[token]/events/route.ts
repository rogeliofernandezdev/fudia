import {NextRequest,NextResponse} from "next/server";

export const dynamic="force-dynamic";

export async function GET(request:NextRequest,{params}:{params:Promise<{token:string}>}){
  const {token}=await params;
  if(!/^[a-f0-9]{32}$/.test(token))return NextResponse.json({code:"delivery_courier_not_found",message:"Este enlace ya no es válido."},{status:404});
  const api=process.env.FOODS_API_URL??"http://localhost:8080";
  try{
      const response=await fetch(`${api}/v1/public/delivery-courier/${encodeURIComponent(token)}/events`,{headers:{Accept:"application/json","X-Fudia-Live-Sources":request.headers.get("X-Fudia-Live-Sources")??""},cache:"no-store",signal:request.signal});
    if(!response.headers.get("content-type")?.includes("application/json"))return NextResponse.json({code:"live_unavailable",message:"El canal Firestore no está disponible."},{status:503});
    return new NextResponse(response.body,{status:response.status,headers:response.ok?{
      "Content-Type":"application/json","Cache-Control":"no-store",
    }:{"Content-Type":response.headers.get("content-type")??"application/json","Cache-Control":"no-store"}});
  }catch{
    return NextResponse.json({code:"live_unavailable",message:"Las actualizaciones en vivo no están disponibles."},{status:503});
  }
}
