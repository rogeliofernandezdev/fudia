"use client";
import {useQuery} from "@tanstack/react-query";
import {useSession} from "@/providers/session-context";
import {getAccessScope} from "../infrastructure/identity-api";

/** Locales y roles que el usuario administra; el backend vuelve a validar cada escritura. */
export function useAccessScope(){
  const {user,organization,location}=useSession();
  return useQuery({
    queryKey:["access-scope",user?.id,organization?.id,location?.id],
    queryFn:getAccessScope,
    enabled:Boolean(user&&organization&&location),
    staleTime:60000,
  });
}
