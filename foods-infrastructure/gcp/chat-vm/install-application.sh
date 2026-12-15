#!/usr/bin/env bash
set -euo pipefail
umask 077
test "$(id -u)" = 0
test -f /var/lib/fudia-chat/bootstrap-complete
test -f /opt/fudia-chat/application.json
python3 /opt/fudia-chat/application.py materialize
python3 /opt/fudia-chat/application.py pull
image=$(python3 -c 'import json;print(json.load(open("/opt/fudia-chat/application.json"))["image"])')
printf 'CHAT_APP_IMAGE=%s\n' "$image" > /opt/fudia-chat/application-image.env
cat > /etc/systemd/system/fudia-chat-app.service <<'UNIT'
[Unit]
Description=Fudia chatbot HTTP tasks and direct SSE
Requires=fudia-chat-data.service
After=network-online.target fudia-chat-data.service
[Service]
Type=simple
EnvironmentFile=/opt/fudia-chat/application-image.env
UMask=0077
Restart=always
RestartSec=5
TimeoutStopSec=90
ExecStartPre=/usr/bin/python3 /opt/fudia-chat/application.py materialize
ExecStartPre=-/usr/bin/docker rm fudia-chat-app
ExecStart=/usr/bin/docker run --name fudia-chat-app --network host --read-only --cap-drop ALL --security-opt no-new-privileges --memory 768m --cpus 1 --pids-limit 128 --tmpfs /tmp:rw,noexec,nosuid,size=32m --log-opt max-size=10m --log-opt max-file=3 --env-file /run/fudia-chat/application.env ${CHAT_APP_IMAGE} uvicorn src.main:app --host 127.0.0.1 --port 8010 --limit-concurrency 240 --timeout-graceful-shutdown 75 --no-access-log
ExecStop=/usr/bin/docker stop --time 80 fudia-chat-app
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now fudia-chat-app.service
for attempt in $(seq 1 45); do
  if curl -fsS http://127.0.0.1:8010/ready > /dev/null; then break; fi
  sleep 2
done
curl -fsS http://127.0.0.1:8010/ready
