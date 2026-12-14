#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 server (Hetzner Cloud). Run as root:
#   curl -fsSL https://raw.githubusercontent.com/khalilbenachir/openpdfeditor/main/deploy/scripts/setup-server.sh | bash -s -- "<your ssh public key>"
# or copy it over and run: bash setup-server.sh "<your ssh public key>"
#
# Installs Docker, makes a "deploy" user that logs in with your SSH key only,
# turns off password and root SSH logins, opens only 22, 80 and 443, adds
# swap, and turns on automatic security updates.
set -euo pipefail
KEY="${1:?pass your SSH public key (the contents of ~/.ssh/id_ed25519.pub)}"

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get -y upgrade
apt-get install -y ca-certificates curl git ufw fail2ban unattended-upgrades

# Docker from Docker's own repository.
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  > /etc/apt/sources.list.d/docker.list
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker

# deploy user with your key.
id deploy >/dev/null 2>&1 || adduser --disabled-password --gecos "" deploy
usermod -aG docker deploy
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
echo "$KEY" > /home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 600 /home/deploy/.ssh/authorized_keys

# SSH: keys only, no root.
cat > /etc/ssh/sshd_config.d/10-openpdfeditor.conf <<'CONF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
CONF
systemctl reload ssh

# Firewall. Docker publishes 80/443 itself; ufw guards everything else.
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

# 4 GB swap, so a LibreOffice spike does not kill Postgres.
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# Security updates install themselves; reboot at 04:00 UTC when one needs it.
cat > /etc/apt/apt.conf.d/52openpdfeditor <<'CONF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:00";
CONF
systemctl enable --now unattended-upgrades fail2ban

# Docker logs and build cache: weekly cleanup.
cat > /etc/cron.weekly/docker-prune <<'CONF'
#!/bin/sh
docker image prune -af --filter "until=168h" >/dev/null
docker builder prune -af --filter "until=168h" >/dev/null
CONF
chmod +x /etc/cron.weekly/docker-prune

echo
echo "Done. Next, as deploy:  ssh deploy@<this server>"
echo "  git clone https://github.com/khalilbenachir/openpdfeditor.git && cd openpdfeditor"
echo "  cp deploy/.env.example deploy/.env  (fill it in)  and put the origin certificate in deploy/certs/"
echo "  deploy/scripts/deploy.sh"
