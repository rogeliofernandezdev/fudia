import {NextRequest,NextResponse} from "next/server";

// Canal en vivo: reenvía el flujo SSE del API sin almacenarlo ni cortarlo por
// tiempo. Es más específica que el proxy general /api/admin/[...path], que espera
// JSON y corta cada petición a los 40 s.
export const dynamic="force-dynamic";

export async function GET(request:NextRequest){
  const api=process.env.FOODS_API_URL??"http://localhost:8080";
  const json=request.headers.get("Accept")?.includes("application/json");
  const headers=new Headers({Accept:json?"application/json":"text/event-stream"});
  const sources=request.headers.get("X-Fudia-Live-Sources");if(sources)headers.set("X-Fudia-Live-Sources",sources);
  const cookie=request.headers.get("cookie");if(cookie)headers.set("cookie",cookie);
  try{
    // Cerrar la pestaña o cambiar de local aborta también la conexión con el API.
    const response=await fetch(`${api}/v1/admin/events`,{headers,cache:"no-store",signal:request.signal});
    if(!response.ok||!response.body){
      return new NextResponse(response.body,{status:response.status,headers:{"Content-Type":response.headers.get("content-type")??"application/json"}});
    }
    return new NextResponse(response.body,{status:200,headers:{
      "Content-Type":json?"application/json":"text/event-stream",
      "Cache-Control":json?"no-store":"no-cache, no-transform",
      "X-Accel-Buffering":"no",
    }});
  }catch{
    return NextResponse.json({code:"live_unavailable",message:"Las actualizaciones en vivo no están disponibles."},{status:503});
  }
}
