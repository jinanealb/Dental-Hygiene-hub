#!/bin/sh
# Install the systemd timer that runs scripts/auto-update.sh every 5 minutes. Run as root from the repo.
# Change the interval: edit OnUnitActiveSec below, rerun this script.
# Pause: systemctl stop chairside-update.timer · Resume: systemctl start chairside-update.timer
# Log: journalctl -u chairside-update -n 50
set -eu
REPO=$(cd "$(dirname "$0")/.." && pwd)
chmod 755 "$REPO/scripts/auto-update.sh"
cat >/etc/systemd/system/chairside-update.service <<EOF
[Unit]
Description=Chairside: pull main from GitHub and deploy changes
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
Environment=HOME=/root
Environment=PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
ExecStart=$REPO/scripts/auto-update.sh
TimeoutStartSec=20min
Nice=10
EOF
cat >/etc/systemd/system/chairside-update.timer <<EOF
[Unit]
Description=Chairside: check GitHub for updates every 5 minutes

[Timer]
OnBootSec=2min
OnUnitActiveSec=5min
RandomizedDelaySec=20s

[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now chairside-update.timer
systemctl list-timers chairside-update.timer --no-pager
