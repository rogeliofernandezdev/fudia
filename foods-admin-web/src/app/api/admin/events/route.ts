import {NextRequest,NextResponse} from "next/server";

// Bootstrap JSON del canal Firestore; nunca abre ni reenvía SSE.
export const dynamic="force-dynamic";

export async function GET(request:NextRequest){
  const api=process.env.FOODS_API_URL??"http://localhost:8080";
  const headers=new Headers({Accept:"application/json"});
  const sources=request.headers.get("X-Fudia-Live-Sources");if(sources)headers.set("X-Fudia-Live-Sources",sources);
  const cookie=request.headers.get("cookie");if(cookie)headers.set("cookie",cookie);
  try{
    // Cerrar la pestaña o cambiar de local aborta también la conexión con el API.
    const response=await fetch(`${api}/v1/admin/events`,{headers,cache:"no-store",signal:request.signal});
    if(!response.headers.get("content-type")?.includes("application/json"))return NextResponse.json({code:"live_unavailable",message:"El canal Firestore no está disponible."},{status:503});
    if(!response.ok||!response.body){
      return new NextResponse(response.body,{status:response.status,headers:{"Content-Type":response.headers.get("content-type")??"application/json"}});
    }
    return new NextResponse(response.body,{status:200,headers:{
      "Content-Type":"application/json",
      "Cache-Control":"no-store",
    }});
  }catch{
    return NextResponse.json({code:"live_unavailable",message:"Las actualizaciones en vivo no están disponibles."},{status:503});
  }
}
