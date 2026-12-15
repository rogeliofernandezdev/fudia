"""Finite HTTP compatibility for the existing Meta callback URL, never SSE."""

import os
import asyncio
import time
from contextlib import asynccontextmanager

import httpx
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2 import id_token
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response


@asynccontextmanager
async def lifespan(app):
    async with httpx.AsyncClient(timeout=25,follow_redirects=False) as client:
        app.state.client=client
        app.state.token=None
        app.state.token_until=0
        app.state.token_lock=asyncio.Lock()
        yield


app=FastAPI(docs_url=None,redoc_url=None,openapi_url=None,lifespan=lifespan)


@app.api_route('/{path:path}',methods=['GET','POST','OPTIONS'])
async def forward(request:Request,path:str):
    if path in ('live','ready','health'):
        return JSONResponse({'service':'fudia-chat-http-edge','mode':os.getenv('MODE','maintenance')})
    if path.startswith('api/chat/live'):
        return Response(status_code=404)
    if os.getenv('MODE')!='forward':
        return JSONResponse({'detail':'El chat se está actualizando. Inténtalo en unos segundos.'},status_code=503,headers={'Retry-After':'5'})
    task=path in {'internal/tasks/process','internal/tasks/relay','internal/tasks/web-live','internal/tasks/reconcile'}
    bridge=task and os.getenv('ALLOW_TASK_BRIDGE')=='true'
    if not (bridge or path=='webhook' or path.startswith(('start/','internal/web-chat/','internal/whatsapp/'))):
        return Response(status_code=404)
    if int(request.headers.get('content-length','0'))>262144:
        return Response(status_code=413)
    body=await request.body()
    if len(body)>262144:return Response(status_code=413)
    headers={name:value for name,value in request.headers.items()
             if name.lower() in {'content-type','x-hub-signature-256','x-fudia-concierge-key','x-fudia-chat-origin','x-fudia-live-sources'}}
    try:
        if bridge:
            # This service remains private under Cloud Run IAM. Its runtime
            # identity is the same exact Tasks caller the VM verifies.
            async with request.app.state.token_lock:
                if time.monotonic()>=request.app.state.token_until:
                    request.app.state.token=await asyncio.to_thread(id_token.fetch_id_token,GoogleRequest(),os.environ['VM_UPSTREAM'])
                    request.app.state.token_until=time.monotonic()+3000
            headers['Authorization']='Bearer '+request.app.state.token
        response=await request.app.state.client.request(request.method,
            os.environ['VM_UPSTREAM'].rstrip('/')+'/'+path,params=request.query_params,headers=headers,content=body,timeout=590 if bridge else 25)
        selected={name:value for name,value in response.headers.items()
                  if name.lower() in {'content-type','location','retry-after','cache-control','referrer-policy','x-fudia-live-uid','x-fudia-live-source','x-fudia-live-version'}}
        return Response(response.content,status_code=response.status_code,headers=selected)
    except httpx.HTTPError:
        return Response(status_code=503,headers={'Retry-After':'5'})
