#!/usr/bin/env bash
set -euo pipefail
test "$(id -u)" = 0
test -f /var/lib/fudia-chat/bootstrap-complete
systemctl is-active fudia-chat-data.service nginx google-cloud-ops-agent.service
python3 -m py_compile /opt/fudia-chat/runtime.py
nginx -t
python3 /opt/fudia-chat/runtime.py check
python3 - <<'PY'
import sys
sys.path.insert(0, '/opt/fudia-chat')
from runtime import redis_command
assert redis_command('SET', 'fudia:infra:recovery-probe', 'migration-check', 'EX', 900) == b'+OK'
print('Isolated infrastructure recovery probe created')
PY
systemctl restart fudia-chat-data.service
for attempt in $(seq 1 30); do
  if python3 /opt/fudia-chat/runtime.py check; then break; fi
  sleep 1
done
python3 - <<'PY'
import sys
sys.path.insert(0, '/opt/fudia-chat')
from runtime import redis_command
assert redis_command('GET', 'fudia:infra:recovery-probe') == b'migration-check'
print('Redis restart preserved probe through AOF: OK')
PY
python3 /opt/fudia-chat/runtime.py backup-restore
python3 - <<'PY'
import sys
sys.path.insert(0, '/opt/fudia-chat')
from runtime import redis_command
assert redis_command('DEL', 'fudia:infra:recovery-probe') == 1
print('Own synthetic probe removed; no business records accessed')
PY
systemctl is-enabled fudia-chat-backup.timer fudia-chat-cert-renew.timer
systemctl list-timers fudia-chat-backup.timer fudia-chat-cert-renew.timer --no-pager
ss -lnt
free -m
df -h /
openssl x509 -in /etc/letsencrypt/live/fudia-chat-ip/fullchain.pem -noout -issuer -dates -ext subjectAltName
