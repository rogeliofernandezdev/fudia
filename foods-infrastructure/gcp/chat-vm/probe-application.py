"""VM-only synthetic SSE load through TLS/Nginx; never creates business data."""

import asyncio
import contextlib
import json
import secrets
import statistics
import time
from types import SimpleNamespace

import httpx

from config.settings import Settings
from src.infrastructure.sse_store import SSEStore, source_id
from src.infrastructure.web_chat import WebChatStore


async def main():
    cfg=Settings()
    web=WebChatStore(cfg.redis_url,300)
    store=SSEStore(web.client,cfg,web)
    origin=cfg.web_chat_url.rstrip('/')
    count=100
    entries=[];latencies=[];ready=0
    gate=asyncio.Event();done=asyncio.Event()
    async with httpx.AsyncClient(timeout=20,limits=httpx.Limits(max_connections=120)) as client:
        async def reader(index):
            nonlocal ready
            data,bootstrap=entries[index]
            async with client.stream('GET',bootstrap['endpoint'],headers={
                'Authorization':'Bearer '+bootstrap['ticket'],'Origin':origin}) as response:
                response.raise_for_status()
                async for line in response.aiter_lines():
                    if line=='event: ready':
                        ready+=1
                        if ready==count:gate.set()
                    if line.startswith('data: ') and 'probe' in line:
                        packet=json.loads(line[6:]);payload=json.loads(packet['payload'])
                        if packet['source']!=f'/api/public/chat/{data.qr}/state' or payload['owner']!=index:
                            raise RuntimeError('Cross-session delivery detected')
                        latencies.append((time.perf_counter()-payload['sent'])*1000)
                        if len(latencies)==count:done.set()
        try:
            for index in range(count):
                qr=secrets.token_hex(16);visitor=secrets.token_urlsafe(32)
                cap=await web.open(qr,visitor,'probe:'+secrets.token_hex(8),'PE')
                data=SimpleNamespace(qr=qr,visitor=visitor,capability=cap)
                boot=await store.issue(data,{'organization':'probe-org-'+str(index),'location':'probe-local-'+str(index)},[source_id('state')],origin)
                entries.append((data,boot))
            tasks=[asyncio.create_task(reader(index)) for index in range(count)]
            await asyncio.wait_for(gate.wait(),30)
            await asyncio.sleep(15)
            for index,(data,bootstrap) in enumerate(entries):
                await store.write(bootstrap['uid'],'state',{
                    'id':source_id('state'),'source':f'/api/public/chat/{data.qr}/state',
                    'version':'1','status':200,'topics':['chat'],
                    'payload':json.dumps({'probe':True,'owner':index,'pending':True,'sent':time.perf_counter()})})
            await asyncio.wait_for(done.wait(),30)
            await asyncio.sleep(15)
            print(json.dumps({'connections':ready,'delivered':len(latencies),'crossSessionDeliveries':0,
                              'latencyMsP50':round(statistics.median(latencies),2),
                              'latencyMsP95':round(sorted(latencies)[int(count*.95)-1],2)}))
        finally:
            for task in locals().get('tasks',[]):task.cancel()
            await asyncio.gather(*locals().get('tasks',[]),return_exceptions=True)
            # Delete only random fixture keys and controls, never a database or shared prefix.
            await asyncio.sleep(1)
            for data,bootstrap in entries:
                keys=[web.key(data.capability),web.key('visitor:'+data.visitor+':'+data.qr+':'+(await web.resolve(data.capability) or {}).get('channel',''))]
                keys.extend([key async for key in web.client.scan_iter(match=store.key(bootstrap['uid'])+'*')])
                keys.extend([key async for key in web.client.scan_iter(match='fudia:web:sse:'+bootstrap['uid']+':*')])
                keys.append(store.control_key(bootstrap['controlToken']))
                await web.client.delete(*keys)
    await web.close()


if __name__=='__main__':
    asyncio.run(main())
