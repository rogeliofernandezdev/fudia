#!/usr/bin/env bash
set -euo pipefail
test "$(id -u)" = 0
curl -fsS http://127.0.0.1:8010/ready > /dev/null
cp -an /etc/nginx/sites-available/fudia-chat /opt/fudia-chat/nginx-before-application.conf
python3 - <<'PY'
from pathlib import Path
path=Path('/etc/nginx/sites-available/fudia-chat')
text=path.read_text()
start=text.index('    location = /health/edge')
text=text[:start]+'''
    location = /health/edge { proxy_pass http://127.0.0.1:8010/ready; }
    location = /api/chat/live/events {
        limit_conn chat_connections 200;
        proxy_pass http://127.0.0.1:8010;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_buffering off;
        proxy_cache off;
        gzip off;
        proxy_read_timeout 90s;
        proxy_connect_timeout 5s;
    }
    location ~ ^/(api/chat/live/subscriptions|internal/web-chat/(session|state|menu|options|messages|tracking|events)|internal/tasks/(process|reconcile|relay|web-live)|internal/whatsapp/(verify|link|gateway/events)|webhook|start/[A-Za-z0-9_-]+)$ {
        limit_req zone=chat_requests burst=40 nodelay;
        proxy_pass http://127.0.0.1:8010;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_connect_timeout 5s;
        proxy_read_timeout 600s;
    }
    location / { return 404; }
}
'''
path.write_text(text)
PY
nginx -t
systemctl reload nginx
