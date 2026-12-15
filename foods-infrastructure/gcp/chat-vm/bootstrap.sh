#!/usr/bin/env bash
set -euo pipefail
umask 077
# No credentials in metadata. Never starts the business application.
test "$(id -u)" = 0
test ! -f /var/lib/fudia-chat/bootstrap-complete || exit 0
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq docker.io docker-compose-v2 nginx python3 python3-venv ca-certificates curl openssl
install -d -m 0750 /opt/fudia-chat /srv/fudia-chat/redis /var/lib/fudia-chat
install -d -m 0755 /var/www/acme
curl -fsS -H 'Metadata-Flavor: Google' http://metadata.google.internal/computeMetadata/v1/instance/attributes/chat-runtime-code -o /opt/fudia-chat/runtime.py
chmod 0700 /opt/fudia-chat/runtime.py
systemctl enable --now docker
if ! test -f /opt/fudia-chat/redis-image; then
  docker pull redis:7.2-bookworm
  docker image inspect redis:7.2-bookworm --format '{{index .RepoDigests 0}}' > /opt/fudia-chat/redis-image
fi
chown 999:999 /srv/fudia-chat/redis
cat > /opt/fudia-chat/compose.yaml <<'YAML'
services:
  redis:
    image: ${REDIS_IMAGE:?digest required}
    container_name: fudia-chat-redis
    user: '999:999'
    restart: unless-stopped
    command: [redis-server, /config/redis.conf]
    ports: ['127.0.0.1:6379:6379']
    volumes:
      - /run/fudia-chat/redis.conf:/config/redis.conf:ro
      - /srv/fudia-chat/redis:/data
    read_only: true
    cap_drop: [ALL]
    security_opt: [no-new-privileges:true]
    mem_limit: 640m
    cpus: 0.5
    pids_limit: 64
    logging:
      driver: json-file
      options: {max-size: '10m', max-file: '3'}
YAML
printf 'REDIS_IMAGE=%s\n' "$(cat /opt/fudia-chat/redis-image)" > /opt/fudia-chat/images.env
cat > /etc/systemd/system/fudia-chat-data.service <<'UNIT'
[Unit]
Description=Fudia chatbot isolated Redis
Requires=docker.service
After=docker.service network-online.target
Wants=network-online.target
[Service]
Type=oneshot
RemainAfterExit=yes
UMask=0077
ExecStartPre=/usr/bin/python3 /opt/fudia-chat/runtime.py materialize
ExecStart=/usr/bin/docker compose --env-file /opt/fudia-chat/images.env -f /opt/fudia-chat/compose.yaml up -d
ExecStop=/usr/bin/docker compose --env-file /opt/fudia-chat/images.env -f /opt/fudia-chat/compose.yaml stop
[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/systemd/system/fudia-chat-backup.service <<'UNIT'
[Unit]
Description=Fudia chatbot Redis verified off-host backup
Requires=fudia-chat-data.service
After=fudia-chat-data.service
[Service]
Type=oneshot
UMask=0077
ExecStart=/usr/bin/python3 /opt/fudia-chat/runtime.py backup
UNIT
cat > /etc/systemd/system/fudia-chat-backup.timer <<'UNIT'
[Unit]
Description=Daily chatbot backup at 06:15 Lima
[Timer]
OnCalendar=*-*-* 11:15:00 UTC
Persistent=true
RandomizedDelaySec=300
[Install]
WantedBy=timers.target
UNIT
cat > /etc/nginx/conf.d/fudia-limits.conf <<'NGINX'
server_tokens off;
log_format fudia_safe '$remote_addr $request_method $status $request_time';
limit_conn_zone $binary_remote_addr zone=chat_connections:1m;
limit_req_zone $binary_remote_addr zone=chat_requests:1m rate=10r/s;
NGINX
cat > /etc/nginx/sites-available/fudia-chat <<'NGINX'
server {
    listen 80 default_server;
    server_name _;
    access_log /var/log/nginx/fudia-access.log fudia_safe;
    client_max_body_size 256k;
    client_body_timeout 15s;
    client_header_timeout 15s;
    send_timeout 30s;
    location /.well-known/acme-challenge/ { root /var/www/acme; }
    location / { add_header Retry-After 300 always; return 503; }
}
NGINX
# Preserve the package file, replace only the enabled symlink.
if test -L /etc/nginx/sites-enabled/default; then unlink /etc/nginx/sites-enabled/default; fi
ln -sfn /etc/nginx/sites-available/fudia-chat /etc/nginx/sites-enabled/fudia-chat
cat > /opt/fudia-chat/application-location.conf.template <<'NGINX'
# Install only after application authorization, SSE tickets and OIDC pass tests.
# Final path must match the application's published contract.
location /api/chat/live/events {
    limit_conn chat_connections 10;
    proxy_pass http://127.0.0.1:8010;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header Connection "";
    proxy_buffering off;
    proxy_cache off;
    gzip off;
    proxy_connect_timeout 5s;
    proxy_read_timeout 90s;
    proxy_send_timeout 30s;
}
# Do not expose /metrics, /docs, /openapi.json. Allowlist application paths.
# /internal/tasks must retain Python's Google OIDC validation.
NGINX
install -d /etc/systemd/journald.conf.d
printf '[Journal]\nSystemMaxUse=100M\nRuntimeMaxUse=50M\n' > /etc/systemd/journald.conf.d/fudia-chat.conf
systemctl restart systemd-journald
cat > /etc/ssh/sshd_config.d/00-fudia-chat.conf <<'SSH'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
AllowAgentForwarding no
X11Forwarding no
SSH
sshd -t
systemctl reload ssh
nginx -t
systemctl enable --now nginx
systemctl reload nginx
systemctl daemon-reload
systemctl enable --now fudia-chat-data.service
for attempt in $(seq 1 30); do
  if python3 /opt/fudia-chat/runtime.py check; then break; fi
  sleep 1
done
python3 /opt/fudia-chat/runtime.py check
python3 /opt/fudia-chat/runtime.py backup
systemctl enable --now fudia-chat-backup.timer
curl -fsS https://dl.google.com/cloudagents/add-google-cloud-ops-agent-repo.sh -o /opt/fudia-chat/install-ops-agent.sh
bash /opt/fudia-chat/install-ops-agent.sh --also-install
touch /var/lib/fudia-chat/bootstrap-complete
echo 'Chat VM infrastructure prepared; business application and traffic cutover remain gated.'
