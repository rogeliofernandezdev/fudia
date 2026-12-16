import type {Query,QueryClient,QueryKey} from "@tanstack/react-query";
import {confirmLiveResponse,invalidateLiveQueryResponses,preferEntityVersion} from "./live-responses";

/** A confirmed complete response updates the view without another HTTP read. */
export function cacheConfirmedQuery<T>(client:QueryClient,queryKey:QueryKey,source:string,data:T){
 void client.cancelQueries({queryKey,exact:true});
 const selected=confirmLiveResponse(source,preferEntityVersion(data,client.getQueryData<T>(queryKey) as T));
 client.setQueryData(queryKey,selected);
}

/** After a partial write, read each affected active query once from the API.
 * Complete responses listed in `confirmed` are already current. Inactive/hidden
 * views are only marked stale; later Firestore notices reuse the pending read.
 * Views closing after this write can defer their read until their next mount. */
export function refreshQueriesAfterWrite(client:QueryClient,keys:readonly QueryKey[],confirmed:readonly QueryKey[]=[],defer:readonly QueryKey[]=[]){
 const cache=client.getQueryCache();
 const preserved=new Set(confirmed.map(queryKey=>cache.find({queryKey,exact:true})).filter(Boolean));
 const queries=new Set(keys.flatMap(queryKey=>cache.findAll({queryKey})).filter(query=>!preserved.has(query)));
 const deferred=new Set(defer.flatMap(queryKey=>cache.findAll({queryKey})));
 const predicate=(query:Query)=>queries.has(query);
 void client.cancelQueries({predicate});
 invalidateLiveQueryResponses(queries);
 if(deferred.size)void client.invalidateQueries({predicate:query=>queries.has(query)&&deferred.has(query),refetchType:"none"},{cancelRefetch:false});
 return client.invalidateQueries({predicate:query=>queries.has(query)&&!deferred.has(query),refetchType:typeof document!=="undefined"&&document.hidden?"none":"active"},{cancelRefetch:false});
}
