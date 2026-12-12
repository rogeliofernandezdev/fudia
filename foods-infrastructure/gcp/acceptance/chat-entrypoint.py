import os, sys
from urllib.parse import urlsplit, urlunsplit, parse_qsl, urlencode
if os.getenv('ACCEPTANCE_REDIS_DB') != '15':
    raise SystemExit('Acceptance Redis guard rejected startup')
u=urlsplit(os.environ['REDIS_URL'])
if u.scheme!='rediss' or u.hostname!='10.60.1.2':
    raise SystemExit('Expected private TLS Redis URI')
if not os.getenv('FUDIA_API_URL','').startswith('https://fudia-acceptance-api-1212-') or not os.environ['FUDIA_API_URL'].endswith('.run.app'):
    raise SystemExit('Acceptance API target rejected')
query=[(k,v) for k,v in parse_qsl(u.query) if k.lower()!='db']
os.environ['REDIS_URL']=urlunsplit((u.scheme,u.netloc,'/15',urlencode(query),''))
if os.getenv('ACCEPTANCE_REDIS_PREFLIGHT')=='1':
    import redis
    from config.settings import Settings
    cfg=Settings()
    r=redis.Redis.from_url(cfg.redis_connection_url)
    if r.connection_pool.connection_kwargs.get('db') != 15:
        raise SystemExit('Parsed Redis DB differs from 15')
    if r.dbsize()!=0:
        raise SystemExit('Acceptance Redis DB is not empty; refusing reuse')
    print('Acceptance Redis DB 15 verified empty over TLS; no writes performed',flush=True)
    r.close()
    raise SystemExit(0)
os.execvpe(sys.argv[1], sys.argv[1:], os.environ)

