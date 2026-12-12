"use client";
import {useQuery} from "@tanstack/react-query";
import {useSession} from "@/providers/session-context";
import {getOrganizationSubscription} from "../infrastructure/identity-api";

export function useOrganizationSubscription(){
 const{user,organization,can}=useSession();
 return useQuery({
  queryKey:["organization-subscription",organization?.id,user?.id],
  queryFn:getOrganizationSubscription,
  enabled:Boolean(user&&organization&&can("subscription.read")),
  // Firestore publica los cambios del plan; poll solo rige para compatibilidad.
  staleTime:60000,
  refetchOnWindowFocus:true,
  meta:{live:["access"],poll:60000},
 });
}
