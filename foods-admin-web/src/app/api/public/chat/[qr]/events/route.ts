import type {NextRequest} from "next/server";
import {proxyChatEvents} from "@/modules/concierge-web/server";

// Bootstrap Firestore finito: nunca se almacena ni se prerenderiza.
export const dynamic="force-dynamic";

export async function GET(request:NextRequest,{params}:{params:Promise<{qr:string}>}) {
  const {qr}=await params;
  return proxyChatEvents(request,qr);
}
