#!/usr/bin/env bash
# Chairside Study: one-time setup on a fresh Ubuntu server. Run as root:  bash setup.sh
# Optional: bash setup.sh your.domain.com   (otherwise a free address based on this server's IP is used)
set -euo pipefail
cd "$(dirname "$0")"

if [ "$(id -u)" -ne 0 ]; then echo "Run this as root (or with sudo)."; exit 1; fi

IP=$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src"){print $(i+1); exit}}')
DOMAIN="${1:-$(echo "$IP" | tr . -).sslip.io}"
echo "==> Setting up Chairside Study at https://$DOMAIN"

# 1. a locked-down user that runs the app
id chairside >/dev/null 2>&1 || useradd --system --home /var/lib/chairside --shell /usr/sbin/nologin chairside

# 2. program and app files
install -d -m 755 /opt/chairside
install -m 755 chairside /opt/chairside/chairside
install -m 644 app.html /opt/chairside/app.html
rm -rf /opt/chairside/vendor && cp -r vendor /opt/chairside/vendor && chmod -R a+rX /opt/chairside/vendor
install -d -m 700 -o chairside -g chairside /var/lib/chairside

# 3. your password (asked once; change later with: sudo chairside-password)
cat > /usr/local/bin/chairside-password <<'EOF'
#!/usr/bin/env bash
sudo -u chairside /opt/chairside/chairside -data /var/lib/chairside -set-password && systemctl restart chairside 2>/dev/null || true
EOF
chmod 755 /usr/local/bin/chairside-password
if [ ! -s /var/lib/chairside/config.json ] || ! grep -q passHash /var/lib/chairside/config.json; then
  echo "==> Choose the password you'll use to sign in to Chairside Study."
  sudo -u chairside /opt/chairside/chairside -data /var/lib/chairside -set-password
fi

# 4. run it as a service that restarts by itself and starts on boot
cat > /etc/systemd/system/chairside.service <<EOF
[Unit]
Description=Chairside Study
After=network-online.target
Wants=network-online.target

[Service]
User=chairside
Group=chairside
ExecStart=/opt/chairside/chairside -app /opt/chairside -data /var/lib/chairside -domain $DOMAIN
Restart=always
RestartSec=3
EnvironmentFile=-/etc/chairside/canvas.env
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=/var/lib/chairside

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now chairside
systemctl restart chairside

# 5. firewall: only SSH and the web
if command -v ufw >/dev/null; then
  ufw allow OpenSSH >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
  ufw --force enable >/dev/null
fi

sleep 4
echo
echo "=============================================================="
echo "  Chairside Study is running."
echo "  Open:  https://$DOMAIN"
echo "  (The first visit can take ~20 seconds while the free HTTPS"
echo "   certificate is created.)"
echo
echo "  Change password:   sudo chairside-password"
echo "  Status / logs:     systemctl status chairside   |   journalctl -u chairside -f"
echo "  Your data lives in /var/lib/chairside (daily copies in backups/)"
echo "=============================================================="
systemctl --no-pager --lines=5 status chairside || true
