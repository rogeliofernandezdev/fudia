#!/usr/bin/env bash
set -euo pipefail

container=fudia-postgres
compose=/opt/fudia-data/compose.yaml

case "$1" in
  inspect)
    test -f "$compose"
    docker exec "$container" pg_isready -q -U postgres -d postgres
    docker inspect --format '{{.Image}} {{.HostConfig.Memory}}' "$container"
    docker exec "$container" psql -X -qAt -U postgres -d postgres -c 'SHOW max_connections'
    ;;
  backup)
    systemctl start fudia-data-backup.service
    ;;
  memory)
    [[ "$2" =~ ^[1-9][0-9]*$ ]]
    # Confirm the installed Compose file describes the running Fudia services.
    # Keep the new container limit across future systemd and Compose restarts.
    tmp=$(mktemp "${compose}.capacity.XXXXXX")
    trap 'rm -f -- "$tmp"' EXIT
    awk -v memory="$2" '
      /^  postgres:$/ { postgres=1 }
      /^  [^ ]/ && $0 != "  postgres:" { postgres=0 }
      postgres && /^    mem_limit: [1-9][0-9]*[mMgG]$/ {
        sub(/: .*/, ": " memory "m"); changed++
      }
      { print }
      END { if (changed != 1) exit 1 }
    ' "$compose" > "$tmp"
    chmod --reference="$compose" "$tmp"
    if [[ "$(docker inspect --format '{{.HostConfig.Memory}}' "$container")" != "$(($2 * 1024 * 1024))" ]]; then
      docker update --memory "${2}m" --memory-swap "${2}m" "$container" >/dev/null
    fi
    if ! cmp -s "$tmp" "$compose"; then
      mv -f -- "$tmp" "$compose"
    fi
    ;;
  *)
    exit 2
    ;;
esac
