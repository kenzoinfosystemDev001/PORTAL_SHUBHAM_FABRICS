#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 22.04/24.04 or Amazon Linux 2023 EC2 instance to run the API WITHOUT Docker:
# Node.js 22 + PM2 (process manager) + Caddy (HTTPS reverse proxy) + cron + swap.
#
# Run as the default user (ubuntu / ec2-user) from the repository root:
#   bash infrastructure/ec2/setup-native.sh api.yourdomain.com
set -euo pipefail
cd "$(dirname "$0")/../.."

API_DOMAIN="${1:-}"
[ -n "$API_DOMAIN" ] || { echo "Usage: bash infrastructure/ec2/setup-native.sh api.yourdomain.com"; exit 1; }

CADDY_VERSION="2.10.2"
case "$(uname -m)" in
  x86_64)  CADDY_ARCH=amd64 ;;
  aarch64) CADDY_ARCH=arm64 ;;
  *) echo "Unsupported CPU architecture: $(uname -m)"; exit 1 ;;
esac

if command -v apt-get >/dev/null 2>&1; then
  OS_FAMILY=debian   # Ubuntu
elif command -v dnf >/dev/null 2>&1; then
  OS_FAMILY=rhel     # Amazon Linux 2023
else
  echo "Unsupported OS: use Ubuntu 22.04/24.04 or Amazon Linux 2023"; exit 1
fi

echo "==> Installing git, cron and build tools"
if [ "$OS_FAMILY" = debian ]; then
  sudo apt-get update -y
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y git cron curl tar gzip ca-certificates
  sudo systemctl enable --now cron
else
  sudo dnf update -y
  sudo dnf install -y git cronie tar gzip
  sudo systemctl enable --now crond
fi

echo "==> Installing Node.js 22"
if ! node -v 2>/dev/null | grep -q '^v22\.'; then
  if [ "$OS_FAMILY" = debian ]; then
    curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
    sudo apt-get install -y nodejs
  else
    curl -fsSL https://rpm.nodesource.com/setup_22.x | sudo bash -
    sudo dnf install -y nodejs
  fi
fi
node -v
npm -v

echo "==> Installing PM2 and enabling it at boot"
sudo npm install -g pm2@6
sudo env PATH="$PATH" pm2 startup systemd -u "$USER" --hp "$HOME"
pm2 install pm2-logrotate >/dev/null
pm2 set pm2-logrotate:max_size 10M >/dev/null
pm2 set pm2-logrotate:retain 7 >/dev/null

echo "==> Installing Caddy ${CADDY_VERSION}"
if ! command -v caddy >/dev/null 2>&1; then
  TMP="$(mktemp -d)"
  curl -fsSL "https://github.com/caddyserver/caddy/releases/download/v${CADDY_VERSION}/caddy_${CADDY_VERSION}_linux_${CADDY_ARCH}.tar.gz" \
    -o "$TMP/caddy.tar.gz"
  tar -xzf "$TMP/caddy.tar.gz" -C "$TMP" caddy
  sudo install -m 755 "$TMP/caddy" /usr/local/bin/caddy
  rm -rf "$TMP"
fi
id caddy >/dev/null 2>&1 || sudo useradd --system --home-dir /var/lib/caddy --create-home --shell /usr/sbin/nologin caddy
sudo mkdir -p /etc/caddy
sudo install -m 644 infrastructure/ec2/Caddyfile.native /etc/caddy/Caddyfile
echo "API_DOMAIN=${API_DOMAIN}" | sudo tee /etc/caddy/caddy.env >/dev/null

sudo tee /etc/systemd/system/caddy.service >/dev/null <<'UNIT'
[Unit]
Description=Caddy reverse proxy for the Shubham Fabrics API
After=network-online.target
Wants=network-online.target

[Service]
Type=notify
User=caddy
Group=caddy
EnvironmentFile=/etc/caddy/caddy.env
ExecStart=/usr/local/bin/caddy run --environ --config /etc/caddy/Caddyfile
ExecReload=/usr/local/bin/caddy reload --config /etc/caddy/Caddyfile --force
TimeoutStopSec=5s
LimitNOFILE=1048576
AmbientCapabilities=CAP_NET_BIND_SERVICE
Restart=on-failure

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable caddy

echo "==> Adding 2 GB swap (keeps the TypeScript build from running out of memory)"
if ! sudo swapon --show | grep -q /swapfile; then
  sudo dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile >/dev/null
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

echo
echo "==> Setup done. Next:"
echo "    1. cp backend/env.ec2.template backend/.env && nano backend/.env"
echo "    2. bash infrastructure/ec2/deploy-native.sh"
echo "    3. sudo systemctl start caddy"
