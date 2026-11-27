#!/usr/bin/env bash
# One-time setup of a fresh Amazon Linux 2023 EC2 instance (x86_64 or arm64/Graviton).
# Run as ec2-user:   bash infrastructure/ec2/setup.sh
# Then log out and back in once so the "docker" group applies.
set -euo pipefail

echo "==> Installing Docker, git and cron"
sudo dnf update -y
sudo dnf install -y docker git cronie
sudo systemctl enable --now docker crond
sudo usermod -aG docker "$USER"

echo "==> Installing the Docker Compose plugin"
ARCH="$(uname -m)"   # x86_64 or aarch64
sudo mkdir -p /usr/local/lib/docker/cli-plugins
sudo curl -fsSL "https://github.com/docker/compose/releases/latest/download/docker-compose-linux-${ARCH}" \
  -o /usr/local/lib/docker/cli-plugins/docker-compose
sudo chmod +x /usr/local/lib/docker/cli-plugins/docker-compose

echo "==> Adding 2 GB swap (keeps the TypeScript build from running out of memory)"
if ! sudo swapon --show | grep -q /swapfile; then
  sudo dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile >/dev/null
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

echo "==> Done. Log out and back in, then follow 'First deploy' in DEPLOY-AWS.md."
