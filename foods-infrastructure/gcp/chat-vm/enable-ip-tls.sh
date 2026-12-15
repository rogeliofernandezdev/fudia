#!/usr/bin/env bash
set -euo pipefail
umask 077
# User explicitly approved Let's Encrypt subscriber terms on 2026-12-15.
test "$(id -u)" = 0
test -f /var/lib/fudia-chat/bootstrap-complete
public_ip=$(curl -fsS -H 'Metadata-Flavor: Google' http://metadata.google.internal/computeMetadata/v1/instance/network-interfaces/0/access-configs/0/external-ip)
python3 -c 'import ipaddress,sys; ipaddress.IPv4Address(sys.argv[1])' "$public_ip"
if ! test -x /opt/fudia-chat/certbot/bin/certbot; then
  python3 -m venv /opt/fudia-chat/certbot
  /opt/fudia-chat/certbot/bin/pip install --disable-pip-version-check 'certbot==5.11.0'
  /opt/fudia-chat/certbot/bin/pip freeze > /opt/fudia-chat/certbot-requirements.lock
fi
certbot=/opt/fudia-chat/certbot/bin/certbot
if ! test -f /etc/letsencrypt/live/fudia-chat-ip/fullchain.pem; then
  "$certbot" certonly --dry-run --non-interactive --agree-tos --register-unsafely-without-email --preferred-profile shortlived --webroot --webroot-path /var/www/acme --ip-address "$public_ip" --cert-name fudia-chat-ip
  "$certbot" certonly --non-interactive --agree-tos --register-unsafely-without-email --preferred-profile shortlived --webroot --webroot-path /var/www/acme --ip-address "$public_ip" --cert-name fudia-chat-ip
fi
cat > /etc/nginx/sites-available/fudia-chat <<NGINX
server {
    listen 80 default_server;
    server_name $public_ip;
    access_log /var/log/nginx/fudia-access.log fudia_safe;
    location /.well-known/acme-challenge/ { root /var/www/acme; }
    location / { return 308 https://$public_ip\$request_uri; }
}
server {
    listen 443 ssl http2 default_server;
    server_name $public_ip;
    ssl_certificate /etc/letsencrypt/live/fudia-chat-ip/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/fudia-chat-ip/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_session_cache shared:chat_tls:1m;
    ssl_session_timeout 1h;
    ssl_session_tickets off;
    access_log /var/log/nginx/fudia-access.log fudia_safe;
    add_header X-Content-Type-Options nosniff always;
    client_max_body_size 256k;
    client_body_timeout 15s;
    client_header_timeout 15s;
    send_timeout 30s;
    limit_conn chat_connections 20;
    location = /health/edge {
        default_type application/json;
        return 200 '{"infrastructure":"prepared","application":"pending"}';
    }
    location = /metrics { return 404; }
    location = /docs { return 404; }
    location = /openapi.json { return 404; }
    location / {
        limit_req zone=chat_requests burst=20 nodelay;
        add_header Retry-After 300 always;
        return 503;
    }
}
NGINX
nginx -t
systemctl reload nginx
install -d -m 0755 /etc/letsencrypt/renewal-hooks/deploy
cat > /etc/letsencrypt/renewal-hooks/deploy/fudia-nginx <<'HOOK'
#!/usr/bin/env bash
set -euo pipefail
nginx -t
systemctl reload nginx
HOOK
chmod 0750 /etc/letsencrypt/renewal-hooks/deploy/fudia-nginx
cat > /etc/systemd/system/fudia-chat-cert-renew.service <<'UNIT'
[Unit]
Description=Renew Fudia chatbot short-lived IP TLS certificate
After=network-online.target nginx.service
Wants=network-online.target
[Service]
Type=oneshot
UMask=0077
ExecStart=/opt/fudia-chat/certbot/bin/certbot renew --quiet
UNIT
cat > /etc/systemd/system/fudia-chat-cert-renew.timer <<'UNIT'
[Unit]
Description=Check Fudia chatbot IP certificate renewal every four hours
[Timer]
OnCalendar=*-*-* 00,04,08,12,16,20:00:00
RandomizedDelaySec=900
Persistent=true
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now fudia-chat-cert-renew.timer
"$certbot" renew --dry-run --run-deploy-hooks --no-random-sleep-on-renew
openssl x509 -in /etc/letsencrypt/live/fudia-chat-ip/fullchain.pem -noout -issuer -dates -ext subjectAltName
