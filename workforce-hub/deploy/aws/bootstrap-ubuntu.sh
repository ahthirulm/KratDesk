#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 22.04/24.04 VPS: Docker, firewall, unattended security updates, swap.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run as root (sudo)."; exit 1; }
apt-get update -y && apt-get install -y ca-certificates curl ufw unattended-upgrades awscli
command -v docker >/dev/null || curl -fsSL https://get.docker.com | sh
ufw default deny incoming; ufw default allow outgoing; ufw allow 22/tcp; ufw allow 80/tcp; ufw allow 443/tcp; ufw --force enable
dpkg-reconfigure -f noninteractive unattended-upgrades
if [ ! -f /swapfile ]; then fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile && echo '/swapfile none swap sw 0 0' >> /etc/fstab; fi
echo "Done. Next: copy deploy/aws/.env.example to deploy/aws/.env, fill it in, then run deploy/aws/update.sh"
