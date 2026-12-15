#!/usr/bin/env bash
set -euo pipefail
umask 077
test "$(id -u)" = 0
cat > /etc/ssh/sshd_config.d/00-fudia-chat.conf <<'SSH'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
AllowAgentForwarding no
X11Forwarding no
SSH
sshd -t
systemctl reload ssh
cat > /opt/fudia-chat/watchdog.sh <<'CHECK'
#!/usr/bin/env bash
set -euo pipefail
fail() { logger -p user.err -t fudia-chat-health "FUDIA_CHAT_INFRA_FAILURE $1"; exit 1; }
openssl x509 -in /etc/letsencrypt/live/fudia-chat-ip/fullchain.pem -noout -checkend 172800 >/dev/null || fail certificate_under_48_hours
test -f /srv/fudia-chat/last-verified-backup || fail backup_never_verified
test "$(find /srv/fudia-chat/last-verified-backup -mmin -1800 -print)" || fail backup_older_than_30_hours
systemctl is-active --quiet fudia-chat-data.service nginx google-cloud-ops-agent.service || fail infrastructure_service_down
systemctl is-enabled --quiet fudia-chat-backup.timer fudia-chat-cert-renew.timer || fail infrastructure_timer_disabled
CHECK
chmod 0700 /opt/fudia-chat/watchdog.sh
cat > /etc/systemd/system/fudia-chat-watchdog.service <<'UNIT'
[Unit]
Description=Fudia chatbot infrastructure certificate and backup watchdog
[Service]
Type=oneshot
ExecStart=/opt/fudia-chat/watchdog.sh
UNIT
cat > /etc/systemd/system/fudia-chat-watchdog.timer <<'UNIT'
[Unit]
Description=Check chatbot certificate and backups hourly
[Timer]
OnBootSec=10min
OnUnitActiveSec=1h
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now fudia-chat-watchdog.timer
systemctl start fudia-chat-watchdog.service
echo 'SSH hardening and infrastructure watchdog checked.'
