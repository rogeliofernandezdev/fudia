"""Prefix-only chatbot snapshot. No customer payload or credentials in output.

Run export on the data VM after draining writers. Run import on the chat VM
before activating ingress. RESTORE preserves serialized streams/groups and
absolute expiry. It never deletes or changes the source.
"""

import base64
import collections
import contextlib
import hashlib
import json
import os
import socket
import ssl
import sys
import time
from pathlib import Path

PREFIXES = ('fudia:concierge:', 'fudia:web:')
SNAPSHOT = """
local ttl=redis.call('PTTL',KEYS[1])
if ttl == -2 then return {} end
local now=redis.call('TIME')
local expires=ttl == -1 and 0 or tonumber(now[1])*1000+math.floor(tonumber(now[2])/1000)+ttl
return {redis.call('DUMP',KEYS[1]),expires,redis.call('TYPE',KEYS[1]).ok}
"""


class Redis:
    def __init__(self, source, database=0):
        self.connection = None
        if source:
            sys.path.insert(0, '/opt/fudia-data')
            import cloud
            cfg, bundle = cloud.config(), cloud.runtime_bundle()
            context = ssl.create_default_context(cafile='/run/fudia-data/ca.crt')
            self.connection = context.wrap_socket(socket.create_connection((cfg['address'],6379),30),
                                                  server_hostname=cfg['address'])
            password=bundle['redisPassword']
        else:
            sys.path.insert(0, '/opt/fudia-chat')
            from runtime import runtime
            self.connection=socket.create_connection(('127.0.0.1',6379),30)
            password=runtime()['redisPassword']
        self.stream=self.connection.makefile('rb')
        self.command('AUTH',password)
        if database not in (0,15):raise RuntimeError('Unapproved migration database')
        if database:self.command('SELECT',database)

    def read(self):
        line=self.stream.readline()
        if not line or line.startswith(b'-'):
            raise RuntimeError('Redis operation failed; payload withheld')
        if line.startswith(b'+'):return line[1:-2]
        if line.startswith(b':'):return int(line[1:])
        if line.startswith(b'*'):
            length=int(line[1:]);return None if length < 0 else [self.read() for _ in range(length)]
        if line.startswith(b'$'):
            length=int(line[1:])
            if length<0:return None
            result=self.stream.read(length)
            if len(result)!=length or self.stream.read(2)!=b'\r\n':raise RuntimeError('Truncated Redis response')
            return result
        raise RuntimeError('Invalid Redis response')

    def command(self,*arguments):
        values=[value if isinstance(value,bytes) else str(value).encode() for value in arguments]
        self.connection.sendall(b'*'+str(len(values)).encode()+b'\r\n'+b''.join(
            b'$'+str(len(value)).encode()+b'\r\n'+value+b'\r\n' for value in values))
        return self.read()

    def keys(self):
        seen=set()
        for prefix in PREFIXES:
            cursor=0
            while True:
                cursor,keys=self.command('SCAN',cursor,'MATCH',prefix+'*','COUNT',500)
                for key in keys:
                    if key not in seen:seen.add(key);yield key
                if cursor==b'0':break

    def close(self):
        self.stream.close();self.connection.close()


def export(destination, inventory=False, side='data'):
    with contextlib.closing(Redis(side=='data')) as redis:
        counts=collections.Counter();total=0;public_qrs=set()
        all_keys=list(redis.keys())
        locks=[key for key in all_keys if key.startswith(b'fudia:concierge:lock:')]
        leases=[key for key in all_keys if key.startswith(b'fudia:concierge:inbound:http-lease:')]
        pending=redis.command('XPENDING','fudia:concierge:inbound','fudia-concierge')
        if not inventory and (locks or leases or (pending and pending[0])):
            raise RuntimeError('Active processing remains; refuse final export')
        output=None if inventory else Path(destination).open('wb')
        try:
            if output:os.chmod(destination,0o600)
            for key in all_keys:
                record=redis.command('EVAL',SNAPSHOT,1,key)
                if not record:continue
                payload,expires,kind=record;total+=len(payload);counts[kind.decode()]+=1
                if inventory and key.startswith((b'fudia:web:',b'fudia:concierge:customer:')) and kind==b'string':
                    with contextlib.suppress(Exception):
                        model=json.loads(redis.command('GET',key))
                        qr=model.get('qr') or model.get('qr_token')
                        if isinstance(qr,str) and len(qr)==32:public_qrs.add(qr)
                if output:
                    item={'key':base64.b64encode(key).decode(),'dump':base64.b64encode(payload).decode(),
                          'expiresAt':expires,'type':kind.decode()}
                    output.write(json.dumps(item,separators=(',',':')).encode()+b'\n')
                    if output.tell()>64*1024*1024:raise RuntimeError('Snapshot exceeds reviewed 64 MiB budget')
        finally:
            if output:output.close()
        result={'keys':sum(counts.values()),'serializedBytes':total,'types':dict(counts),
                'conversationLocks':len(locks),'httpLeases':len(leases),'streamPending':pending[0] if pending else 0}
        if inventory:result['publicQRs']=sorted(public_qrs)[:5]
        else:
            with Path(destination).open('rb') as source:result['sha256']=hashlib.file_digest(source,'sha256').hexdigest()
        print(json.dumps(result))


def restore(source, verify=False, side='chat', database=0, cleanup=False):
    counts=collections.Counter()
    if cleanup and database!=15:raise RuntimeError('Fixture cleanup is only permitted in database 15')
    if not verify and not cleanup and database==0 and '--writers-drained' not in sys.argv:
        raise RuntimeError('Final import requires verified drained writers')
    with contextlib.closing(Redis(side=='data',database)) as redis,Path(source).open('rb') as stream:
        for line in stream:
            item=json.loads(line);key=base64.b64decode(item['key']);payload=base64.b64decode(item['dump'])
            if not any(key.startswith(prefix.encode()) for prefix in PREFIXES):raise RuntimeError('Unapproved key prefix')
            expires=item['expiresAt']
            if cleanup:
                redis.command('DEL',key);counts['removedFixtureKeys']+=1;continue
            if expires and expires<=time.time()*1000:counts['expired']+=1;continue
            if verify:
                stored=redis.command('DUMP',key)
                if stored!=payload:raise RuntimeError('Snapshot verification failed; key withheld')
                ttl=redis.command('PTTL',key)
                if expires and abs(time.time()*1000+ttl-expires)>1500:raise RuntimeError('Expiry verification failed')
                if not expires and ttl!=-1:raise RuntimeError('Persistent key expiry changed')
            else:
                args=['RESTORE',key,expires,payload,'REPLACE']
                if expires:args.append('ABSTTL')
                redis.command(*args)
            counts['verified' if verify else 'restored']+=1
    print(json.dumps(dict(counts)))


if __name__=='__main__':
    try:
        side=next((argument.split('=',1)[1] for argument in sys.argv if argument.startswith('--side=')),None)
        database=int(next((argument.split('=',1)[1] for argument in sys.argv if argument.startswith('--database=')),'0'))
        if side and side not in ('data','chat'):raise RuntimeError('Unknown VM side')
        if sys.argv[1]=='inventory':export('',True,side or 'data')
        elif sys.argv[1]=='export':export(sys.argv[2],side=side or 'data')
        elif sys.argv[1]=='import':restore(sys.argv[2],side=side or 'chat',database=database)
        elif sys.argv[1]=='verify':restore(sys.argv[2],True,side or 'chat',database)
        elif sys.argv[1]=='cleanup-fixture':restore(sys.argv[2],side=side or 'chat',database=database,cleanup=True)
        else:raise RuntimeError('Unknown operation')
    except Exception as error:
        print('Migration failed: '+type(error).__name__+'; no payload logged',file=sys.stderr)
        sys.exit(1)
