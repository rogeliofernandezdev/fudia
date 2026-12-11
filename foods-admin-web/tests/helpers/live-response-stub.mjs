// Existing HTTP/legacy-channel harnesses keep their narrow boundary. The
// complete Firestore cache has independent behavioral and browser tests.
export const liveResponseStub={readLiveResponse:()=>undefined,rememberLiveResponse:()=>{},clearLiveResponses:()=>{},shouldProjectRead:()=>false,liveReceivedAt:(_data,fallback)=>fallback};
