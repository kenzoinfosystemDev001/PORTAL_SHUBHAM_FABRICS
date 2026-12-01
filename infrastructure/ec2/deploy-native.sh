#!/usr/bin/env bash
# Deploy the NestJS API on EC2 without Docker: update code, build, restart under PM2, health-check.
# If the build or the health check fails, the previous commit is rebuilt and restarted.
#
# Run from anywhere on the server (GitHub Actions runs it over SSH on every push to main):
#   bash ~/PORTAL_SHUBHAM_FABRICS/infrastructure/ec2/deploy-native.sh
# Optional environment:
#   DEPLOY_REF     commit or ref to deploy (default: origin/$DEPLOY_BRANCH)
#   DEPLOY_BRANCH  branch to fetch (default: main)
set -euo pipefail
SCRIPT="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"
cd "$(dirname "$SCRIPT")/../.."

BRANCH="${DEPLOY_BRANCH:-main}"
HEALTH_URL="http://127.0.0.1:3001/"

[ -f backend/.env ] || { echo "backend/.env is missing - copy backend/env.ec2.template and fill it in."; exit 1; }

# Step 1: update the code, then re-run the NEW copy of this script, so changes to this
# file take effect in the same deploy (bash reads scripts while running them).
if [ "${1:-}" != "--updated" ]; then
  PREV_COMMIT="$(git rev-parse HEAD)"
  echo "==> Fetching ${BRANCH}"
  git fetch --prune origin "$BRANCH"
  git reset --hard "${DEPLOY_REF:-origin/$BRANCH}"
  echo "==> Deploying $(git log -1 --format='%h %s')"
  exec bash "$SCRIPT" --updated "$PREV_COMMIT"
fi
PREV_COMMIT="${2:-}"

export NODE_OPTIONS="--max-old-space-size=1536"

# Each step ends in "|| return 1": bash ignores `set -e` inside functions called from `if`.
build() {
  echo "==> Installing dependencies (API workspaces only)"
  npm ci --include=dev --no-audit --no-fund \
    --workspace=@shubham/api \
    --workspace=@shubham/types \
    --workspace=@shubham/config \
    --workspace=@shubham/validation \
    --workspace=@shubham/database \
    --include-workspace-root || return 1
  echo "==> Generating Prisma client"
  npx prisma generate --schema=packages/database/prisma/schema.prisma || return 1
  echo "==> Building"
  npm run build:ordered || return 1
}

restart_and_check() {
  echo "==> Restarting API"
  pm2 startOrReload infrastructure/ec2/ecosystem.config.js --update-env || return 1
  echo "==> Waiting for health check at ${HEALTH_URL}"
  for _ in $(seq 1 30); do
    if curl -fsS -m 3 "$HEALTH_URL" >/dev/null 2>&1; then
      pm2 save >/dev/null
      echo "==> API is healthy"
      return 0
    fi
    sleep 2
  done
  echo "!! API did not become healthy. Last log lines:"
  pm2 logs shubham-api --lines 40 --nostream || true
  return 1
}

rollback() {
  if [ -z "$PREV_COMMIT" ] || [ "$PREV_COMMIT" = "$(git rev-parse HEAD)" ]; then
    echo "!! No earlier commit to roll back to."
    exit 1
  fi
  echo "!! Deploy failed - rolling back to ${PREV_COMMIT}"
  git reset --hard "$PREV_COMMIT"
  if build && restart_and_check; then
    echo "!! Rolled back to $(git log -1 --format='%h %s'). The new commit was NOT deployed."
  else
    echo "!! Rollback also failed. Check: pm2 logs shubham-api"
  fi
  exit 1
}

if build && restart_and_check; then
  echo "==> Deployed $(git log -1 --format='%h %s')"
else
  rollback
fi
