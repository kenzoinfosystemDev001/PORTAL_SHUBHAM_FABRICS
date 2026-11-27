#!/usr/bin/env bash
# Pull the latest code, rebuild the API image and restart it. Run from the repo root on EC2:
#   bash infrastructure/ec2/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/../.."

[ -f backend/.env ] || { echo "backend/.env is missing - copy backend/env.ec2.template and fill it in."; exit 1; }
[ -f infrastructure/docker/.env ] || { echo "infrastructure/docker/.env is missing - it must contain API_DOMAIN=api.yourdomain.com"; exit 1; }

echo "==> Pulling latest code"
git pull --ff-only

echo "==> Building API image"
docker build -f infrastructure/docker/Dockerfile.ec2-api -t shubham-api:latest .

echo "==> Restarting containers"
docker compose -f infrastructure/docker/docker-compose.ec2.yml up -d
docker image prune -f >/dev/null

echo "==> Status"
docker compose -f infrastructure/docker/docker-compose.ec2.yml ps
