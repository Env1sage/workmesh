#!/usr/bin/env bash
# Locks down a new Ubuntu 24.04 server and installs what WorkMesh needs. Run once, as root, from this folder.
set -euo pipefail
cd "$(dirname "$0")"
[[ "$EUID" -eq 0 ]] || { echo 'Run this with sudo.' >&2; exit 1; }
owner="${SUDO_USER:?Run this with sudo from your own login, not as root}"
home="$(getent passwd "$owner" | cut -d: -f6)"
# Passwords are turned off below, so stop here if no key works yet.
[[ -s "$home/.ssh/authorized_keys" ]] || { echo "Add your SSH key to $home/.ssh/authorized_keys first." >&2; exit 1; }

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get -y upgrade
apt-get install -y docker.io docker-compose-v2 docker-buildx ufw fail2ban unattended-upgrades curl openssl git

cat > /etc/ssh/sshd_config.d/00-workmesh.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
X11Forwarding no
MaxAuthTries 3
EOF
sshd -t
systemctl reload ssh

ufw default deny incoming
ufw default allow outgoing
ufw limit 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF
cat > /etc/apt/apt.conf.d/52workmesh <<'EOF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "22:00";
EOF
systemctl enable --now docker fail2ban unattended-upgrades

if ! swapon --show | grep -q .; then
  fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

cat > /etc/systemd/system/workmesh-backup.service <<EOF
[Unit]
Description=WorkMesh backup
After=docker.service
[Service]
Type=oneshot
ExecStart=$PWD/backup.sh
EOF
cat > /etc/systemd/system/workmesh-backup.timer <<'EOF'
[Unit]
Description=WorkMesh backup every night
[Timer]
OnCalendar=*-*-* 20:30:00 UTC
Persistent=true
[Install]
WantedBy=timers.target
EOF
cat > /etc/systemd/system/workmesh-deploy.service <<EOF
[Unit]
Description=WorkMesh update
After=docker.service network-online.target
[Service]
Type=oneshot
ExecStart=$PWD/deploy.sh
EOF
cat > /etc/systemd/system/workmesh-deploy.timer <<'EOF'
[Unit]
Description=WorkMesh looks for an approved version
[Timer]
OnBootSec=5min
OnUnitInactiveSec=5min
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now workmesh-backup.timer
echo 'Done. Keep this window open and check you can still sign in from a second one.'
