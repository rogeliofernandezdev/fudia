#!/usr/bin/env bash
set -euo pipefail
umask 077
# No credentials in metadata/startup arguments. Run once after copying this directory.
test "$(id -u)" = 0
test -f /opt/fudia-data/config.json
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq docker.io docker-compose-v2 python3 openssl ca-certificates curl
systemctl enable --now docker
install -d -m 0750 /srv/fudia-data/postgres /srv/fudia-data/redis /srv/fudia-data/backups
chown 999:999 /srv/fudia-data/postgres /srv/fudia-data/redis
install -d -m 0700 /run/fudia-data
if ! test -f /etc/fudia-data-images.env; then
  docker pull postgres:18-bookworm
  docker pull redis:7.2-bookworm
  postgres_base=$(docker image inspect postgres:18-bookworm --format '{{index .RepoDigests 0}}')
  redis_image=$(docker image inspect redis:7.2-bookworm --format '{{index .RepoDigests 0}}')
  docker build --build-arg "POSTGRES_BASE=$postgres_base" -f /opt/fudia-data/Dockerfile.postgres -t fudia-postgres:18 /opt/fudia-data
  postgres_image=$(docker image inspect fudia-postgres:18 --format '{{.Id}}')
  printf 'POSTGRES_IMAGE=%s\nREDIS_IMAGE=%s\n' "$postgres_image" "$redis_image" > /etc/fudia-data-images.env
  printf '%s\n%s\n' "$postgres_base" "$redis_image" > /opt/fudia-data/base-images.txt
fi
python3 /opt/fudia-data/cloud.py initialize
cat > /etc/systemd/system/fudia-data.service <<'UNIT'
[Unit]
Description=Fudia PostgreSQL and Redis
Requires=docker.service
After=docker.service network-online.target
Wants=network-online.target
[Service]
Type=oneshot
RemainAfterExit=yes
UMask=0077
ExecStartPre=/usr/bin/python3 /opt/fudia-data/cloud.py materialize
ExecStart=/usr/bin/docker compose --env-file /etc/fudia-data-images.env -f /opt/fudia-data/compose.yaml up -d
ExecStop=/usr/bin/docker compose --env-file /etc/fudia-data-images.env -f /opt/fudia-data/compose.yaml stop
[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/systemd/system/fudia-data-backup.service <<'UNIT'
[Unit]
Description=Fudia encrypted-disk to private GCS backup
Requires=fudia-data.service
After=fudia-data.service
[Service]
Type=oneshot
UMask=0077
ExecStart=/usr/bin/python3 /opt/fudia-data/cloud.py backup
UNIT
cat > /etc/systemd/system/fudia-data-backup.timer <<'UNIT'
[Unit]
Description=Daily Fudia data backup at 06:00 Lima
[Timer]
OnCalendar=*-*-* 11:00:00 UTC
Persistent=true
RandomizedDelaySec=300
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now fudia-data.service
# Enable the backup timer only after restore and its rehearsal succeed.
echo 'VM runtime initialized; restore and backup verification are still required.'
