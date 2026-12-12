// Existing HTTP/legacy-channel harnesses keep their narrow boundary. The
// complete Firestore cache has independent behavioral and browser tests.
export const liveResponseStub={captureLiveReadOwner:()=>()=>{},clearLiveScope:()=>{},liveReadToken:()=>0,readLiveResponse:()=>undefined,rememberLiveResponse:()=>{},clearLiveResponses:()=>{},shouldProjectRead:()=>false,liveReceivedAt:(_data,fallback)=>fallback};
