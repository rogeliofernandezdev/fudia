export type SSEPacket = {event: string; data: string; id: string};

/** Incremental UTF-8/SSE decoder. Comments are transport keepalives only. */
export async function readSSE(
  body: ReadableStream<Uint8Array>,
  receive: (packet: SSEPacket) => void,
  chunkReceived: () => void,
  signal: AbortSignal,
){
  const reader=body.getReader(),decoder=new TextDecoder();
  let buffer="",event="message",id="",data:string[]=[];
  const limit=2*1024*1024;
  const line=(value:string)=>{
    if(value.endsWith("\r"))value=value.slice(0,-1);
    if(!value){if(data.length)receive({event,id,data:data.join("\n")});event="message";id="";data=[];return}
    if(value.startsWith(":"))return;
    const separator=value.indexOf(":"),field=separator<0?value:value.slice(0,separator);
    let content=separator<0?"":value.slice(separator+1);if(content.startsWith(" "))content=content.slice(1);
    if(field==="event")event=content;
    if(field==="data")data.push(content);
    if(field==="id"&&!content.includes("\0")&&content.length<=120)id=content;
  };
  try{
    while(!signal.aborted){
      const next=await reader.read();if(next.done)break;
      chunkReceived();buffer+=decoder.decode(next.value,{stream:true});
      if(buffer.length+data.reduce((size,value)=>size+value.length,0)>limit)throw new Error("chat_sse_frame_too_large");
      let end:number;
      while((end=buffer.indexOf("\n"))>=0){line(buffer.slice(0,end));buffer=buffer.slice(end+1);if(signal.aborted)return}
    }
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}
