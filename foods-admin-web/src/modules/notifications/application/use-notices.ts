"use client";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {useSession} from "@/providers/session-context";
import {invalidateLiveResponses,optimisticallyUpdateLiveResponse} from "@/shared/live/live-responses";
import type {NoticeFeed} from "../domain/types";
import {getNotices,markAllNoticesRead,markNoticeRead} from "../infrastructure/notices-api";

/** Firestore entrega la campana autorizada para cada rol. */

export function useNotices(){
 const{user,organization,location,can}=useSession();
 const enabled=Boolean(user&&organization&&location&&(can("tables.read")||can("cash.manage")||can("personnel.approve")));
 const queryKey=["staff-notices",organization?.id,location?.id,user?.id];
 const queryClient=useQueryClient();
 // La campana sigue los DTO del canal, también con la pestaña oculta.
 const feed=useQuery({queryKey,queryFn:getNotices,enabled,staleTime:10000,meta:{live:["notices"],liveWhileHidden:true},refetchOnWindowFocus:false});
 // La lectura se refleja al instante y se reconcilia con el servidor al terminar.
 const markRead=<TInput,>(update:(feed:NoticeFeed,input:TInput)=>NoticeFeed)=>({
  onMutate:async(input:TInput)=>{
   await queryClient.cancelQueries({queryKey});
   const previous=queryClient.getQueryData<NoticeFeed>(queryKey);
   const rollback=previous?optimisticallyUpdateLiveResponse<NoticeFeed>("/api/admin/notices",feed=>update(feed,input)):undefined;
   const optimistic=previous?queryClient.setQueryData<NoticeFeed>(queryKey,update(previous,input)):undefined;
   return{previous,optimistic,rollback};
  },
  onError:(_error:Error,_input:TInput,context?:{previous?:NoticeFeed;optimistic:NoticeFeed|undefined;rollback?:()=>void})=>{
   context?.rollback?.();
   if(context?.previous&&queryClient.getQueryData(queryKey)===context.optimistic)queryClient.setQueryData(queryKey,context.previous);
   // Reconcile a failed/uncertain write once through HTTP; never restore an old
   // snapshot over another read, a new notice or a newer Firestore revision.
   invalidateLiveResponses("/api/admin/notices",0);
  },
  onSettled:()=>queryClient.invalidateQueries({queryKey}),
 });
 const readOne=useMutation({mutationFn:markNoticeRead,...markRead<string>((previous,id)=>({unread:Math.max(0,previous.unread-(previous.items.some(item=>item.id===id&&!item.read)?1:0)),items:previous.items.map(item=>item.id===id?{...item,read:true}:item)}))});
 const readAll=useMutation({mutationFn:markAllNoticesRead,...markRead<void>(previous=>({unread:0,items:previous.items.map(item=>({...item,read:true}))}))});
 return{
  enabled,feed,readAll,
  read:(id:string)=>{
   const previous=queryClient.getQueryData<NoticeFeed>(queryKey);
   const target=previous?.items.find(item=>item.id===id);
   if(!previous||!target||target.read)return;
   readOne.mutate(id);
  },
 };
}
