// Narrow UI harness boundary. Cache/network behavior is exercised with the real
// QueryClient in confirmed-queries.test.mjs and the browser regressions.
export const confirmedQueryStub={
 refreshQueriesAfterWrite:(client,keys)=>Promise.all(keys.map(queryKey=>client.invalidateQueries({queryKey}))),
 cacheConfirmedQuery:(client,key,_source,data)=>client.setQueryData?.(key,data),
};
export const orderCacheStub={cacheConfirmedOrder:(client,order)=>client.setQueryData?.(["order",order.id],order)};
