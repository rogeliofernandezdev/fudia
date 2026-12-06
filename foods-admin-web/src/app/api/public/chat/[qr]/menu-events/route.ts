import {NextRequest} from "next/server";
import {proxyChatEvents} from "@/modules/concierge-web/infrastructure/chat-bff";

export const dynamic="force-dynamic";
export async function GET(request:NextRequest,{params}:{params:Promise<{qr:string}>}){
  return proxyChatEvents(request,(await params).qr,"menu");
}
