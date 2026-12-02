# Deploying on AWS: EC2 (API) + Neon (database) + Amplify (portal)

No application code, workflow or database change is needed. Everything here is **new files**:

| File (copy to the same path in the repo) | Purpose |
|---|---|
| `amplify.yml` | Amplify build spec for the Next.js portal |
| `frontend/env.amplify.template` | Variables to enter in the Amplify console |
| `.dockerignore` | Keeps `node_modules`, `.env` files and `.git` out of Docker builds |
| `infrastructure/docker/Dockerfile.ec2-api` | API image (adds OpenSSL for Prisma, correct build order) |
| `infrastructure/docker/docker-compose.ec2.yml` | API + Caddy (HTTPS) on EC2 |
| `infrastructure/docker/Caddyfile.ec2` | Reverse proxy and automatic Let's Encrypt certificate |
| `backend/env.ec2.template` | Template for `backend/.env` on the server |
| `infrastructure/ec2/setup.sh` | One-time server setup (Docker, Compose, swap, cron) |
| `infrastructure/ec2/deploy.sh` | Pull, rebuild, restart |
| `infrastructure/ec2/deadline-alerts.cron` | Runs the deadline-alerts job on a schedule |
| `infrastructure/ec2/setup-native.sh` | **No-Docker** server setup (Node 22, PM2, Caddy, swap, cron) |
| `infrastructure/ec2/deploy-native.sh` | **No-Docker** deploy: pull, build, PM2 restart, health check, rollback |
| `infrastructure/ec2/ecosystem.config.js` | PM2 process definition for the API |
| `infrastructure/ec2/Caddyfile.native` | HTTPS reverse proxy to the API on `127.0.0.1:3001` |
| `.github/workflows/deploy-api-ec2.yml` | Auto-deploys the API to EC2 on every push to `main` |

The existing `Dockerfile.api`, `Dockerfile.web`, `docker-compose.yml` and `nginx.conf` are untouched.

> **Two ways to run the API on EC2.** Section 2 below is the **recommended no-Docker setup**
> (Node + PM2, auto-deployed by GitHub Actions). Section 2-D is the original Docker setup, kept for reference.

> **Architecture note.** The portal's browser code calls its own Next.js routes (`/api/...` on the
> Amplify domain), which query Neon directly. The portal works fully on Amplify + Neon; the NestJS
> API on EC2 is a separate service (REST, Swagger at `/api/docs`, floor-board websocket).

---

## 0. Before you start
- **Region:** in Neon, note your project's region (e.g. `aws-ap-southeast-1`). Create the EC2
  instance and the Amplify app in **the same AWS region**. Cross-region adds latency to every query.
- **Secrets:** generate two values and keep them in a password manager:
  - `AUTH_SECRET` / `JWT_SECRET` (same value): `openssl rand -base64 48`
  - `CRON_SECRET`: `openssl rand -hex 24`
- **Neon URL:** Neon → Connect → *Pooled connection* (host contains `-pooler`).
- **Domain (recommended):** e.g. `portal.yourdomain.com` (Amplify) and `api.yourdomain.com` (EC2).

## 1. Frontend on Amplify
1. Commit the new files (above) to the repo.
2. Amplify console → **Create new app** → GitHub → this repository, branch `main`.
3. Tick **"My app is a monorepo"**, root directory `frontend`. Amplify detects `amplify.yml`.
4. **Environment variables:** enter everything from `frontend/env.amplify.template`
   (`AMPLIFY_MONOREPO_APP_ROOT`, `DATABASE_URL`, `AUTH_SECRET`, `CRON_SECRET`, `CLOUDINARY_URL`,
   `NEXT_PUBLIC_API_URL`, `SKIP_AUTO_MIGRATIONS=1`).
5. Deploy. After the first deploy, set `NEXT_PUBLIC_API_URL` to the real Amplify URL
   (`https://main.<id>.amplifyapp.com/api` or your custom domain) and redeploy.
6. Optional: **Custom domains** → add `portal.yourdomain.com`. Then update `NEXT_PUBLIC_API_URL`,
   `CORS_ORIGIN` (EC2) and `PORTAL_URL` (cron) to it.

Check: open the URL, sign in, open a department screen.

Amplify rebuilds and redeploys the portal automatically on every push to `main`. Nothing else to set up.

## 2. Backend on EC2 (no Docker, auto-deploy from GitHub)

**How a push reaches AWS:**
```
git push origin main
  ├─► Amplify ─────────────► builds frontend/ ─► portal live          (automatic)
  └─► GitHub Actions (only if backend/, packages/, lockfile or infrastructure/ec2/ changed)
        1. Build check on GitHub's runner - a broken build never reaches the server
        2. SSH to EC2 ─► infrastructure/ec2/deploy-native.sh
             git reset to the pushed commit ─► npm ci ─► prisma generate ─► build
             ─► pm2 restart ─► health check http://127.0.0.1:3001/
             ─► if it fails: rebuild + restart the previous commit, job turns red
```

### 2.1 Server (one time)
1. **Launch instance:** Ubuntu 24.04 LTS or Amazon Linux 2023, **64-bit (Arm)**, `t4g.small` (2 GB), 20 GB gp3 disk, with a key pair
   (download the `.pem`).
2. **Security group:** inbound 80 and 443 from anywhere. **22 from anywhere** (`0.0.0.0/0`), because
   GitHub's runners connect from changing IP addresses. Amazon Linux only accepts SSH keys, never
   passwords, so keep the `.pem` safe. (Stricter alternative: deploy via AWS SSM instead of SSH.)
3. **Elastic IP:** allocate and associate it with the instance.
4. **DNS:** A record `api.yourdomain.com` → the Elastic IP. (Required for the HTTPS certificate.)
5. SSH in and run:
   ```bash
   git clone https://github.com/shubhamfabricsindia1-bit/PORTAL_SHUBHAM_FABRICS.git
   cd PORTAL_SHUBHAM_FABRICS
   bash infrastructure/ec2/setup-native.sh api.yourdomain.com
   cp backend/env.ec2.template backend/.env && nano backend/.env     # fill in values
   bash infrastructure/ec2/deploy-native.sh                          # first build + start
   sudo systemctl start caddy                                        # HTTPS
   ```
6. Check: `https://api.yourdomain.com/` returns `{"status":"ok",...}` and
   `https://api.yourdomain.com/api/docs` shows Swagger.

### 2.2 GitHub auto-deploy (one time)
GitHub → repository → **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Value |
|---|---|
| `EC2_HOST` | the Elastic IP (or `api.yourdomain.com`) |
| `EC2_USER` | `ubuntu` on Ubuntu, `ec2-user` on Amazon Linux |
| `EC2_SSH_KEY` | the whole content of the `.pem` file, including the `BEGIN`/`END` lines |
| `EC2_KNOWN_HOSTS` | optional, recommended: output of `ssh-keyscan <Elastic IP>` run from your PC |

Then **Actions → Deploy API to EC2 → Run workflow** once to test it. From now on every push to `main`
that changes the backend deploys by itself. A red job means the new code was not deployed (the
server keeps running the previous version); open the job log to see why.

### 2.3 Day to day
- **Logs:** `pm2 logs shubham-api` · **Status:** `pm2 status` · **Restart:** `pm2 restart shubham-api`
- **Manual deploy:** `bash ~/PORTAL_SHUBHAM_FABRICS/infrastructure/ec2/deploy-native.sh`
- **Changed `backend/.env`:** `pm2 restart shubham-api --update-env`
- The API stops at startup if it cannot reach Neon, so a wrong `DATABASE_URL` shows as a failed
  health check. Check `pm2 logs shubham-api`.

## 2-D. Backend on EC2 with Docker (alternative)
1. **Launch instance:** Amazon Linux 2023, `t4g.small` (2 GB, arm64), 20 GB gp3 disk.
2. **Security group:** inbound 80 and 443 from anywhere; 22 from **your IP only**.
3. **Elastic IP:** allocate and associate it with the instance.
4. **DNS:** A record `api.yourdomain.com` → the Elastic IP. (Required for the HTTPS certificate.)
5. SSH in and run:
   ```bash
   git clone https://github.com/shubhamfabricsindia1-bit/PORTAL_SHUBHAM_FABRICS.git
   cd PORTAL_SHUBHAM_FABRICS
   bash infrastructure/ec2/setup.sh
   exit            # log back in so the docker group applies
   ```
6. **First deploy:**
   ```bash
   cd PORTAL_SHUBHAM_FABRICS
   cp backend/env.ec2.template backend/.env && nano backend/.env     # fill in values
   echo 'API_DOMAIN=api.yourdomain.com' > infrastructure/docker/.env
   bash infrastructure/ec2/deploy.sh
   ```
7. Check: `https://api.yourdomain.com/` returns `{"status":"ok",...}` and
   `https://api.yourdomain.com/api/docs` shows Swagger.

**Updates later:** `bash infrastructure/ec2/deploy.sh`
**Logs:** `docker logs -f shubham_api`

## 3. Deadline-alerts schedule
On the EC2 server:
```bash
echo 'CRON_SECRET=<same as Amplify>'                    | sudo tee    /etc/shubham-cron.env
echo 'PORTAL_URL=https://main.<id>.amplifyapp.com'      | sudo tee -a /etc/shubham-cron.env
sudo chmod 600 /etc/shubham-cron.env
sudo cp infrastructure/ec2/deadline-alerts.cron /etc/cron.d/shubham-deadline-alerts
```
The default schedule is every 15 minutes. Edit the file to change it.

## 3-S. Photos in S3 (fabric photos, garment images, branding)
Without the four `S3_*` variables, images stay in the database. With them, new images go to a **private**
bucket; the portal checks the signed-in user (and department) and then redirects to a 1-hour signed URL.

1. **Bucket:** S3 → Create bucket → name e.g. `shubhamfabrics-photos`, region **us-east-2** (same as Neon and
   Amplify) → keep **Block all public access** ON → Bucket Versioning optional → Create.
2. **IAM user for the app:** IAM → Users → Create user `shubham-portal-s3` (no console access) → Attach policies
   directly → Create policy (JSON), replacing the bucket name:
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [{
       "Effect": "Allow",
       "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
       "Resource": "arn:aws:s3:::shubhamfabrics-photos/*"
     }]
   }
   ```
   Then the user → Security credentials → Create access key → "Application running outside AWS".
3. **Database migration** (once, before deploying this version), on the EC2 server:
   `cd ~/PORTAL_SHUBHAM_FABRICS && git pull && node scripts/apply-appearance-migrations.js`
4. **Amplify** → Environment variables: `S3_BUCKET`, `S3_REGION=us-east-2`, `S3_ACCESS_KEY_ID`,
   `S3_SECRET_ACCESS_KEY` → Save → Redeploy. (Names must not start with `AWS_`; Amplify rejects those.)
5. **Move existing images** out of the database (optional, re-runnable): see the header of
   `scripts/move-images-to-s3.js` (`--dry-run` first).

Deleting a Production Sheet removes its rows; their S3 objects stay (cheap). Excel/stock-sheet uploads still
live in the database.

## 4. Things to know
- **Database migrations are not applied on deploy.** Builds never run
  `scripts/apply-appearance-migrations.js`, and `SKIP_AUTO_MIGRATIONS=1` (set in Amplify) stops the
  running portal from applying them at startup. When a release adds a file to
  `packages/database/prisma/manual-migrations`, run it once **before** deploying that release, from any
  machine with `DATABASE_URL` set:
  `node scripts/apply-appearance-migrations.js`
- **Request limits on Amplify:** about 30 s per request and about 6 MB per request/response body.
  Very large uploads, exports or a large APK in `frontend/public/` can hit this; host big files on
  S3 or Cloudinary.
- **Secrets in builds:** `amplify.yml` writes the selected variables to `frontend/.env.production`
  inside the build only. That file is git-ignored and never committed.

## 5. Optional hardening (code change, not required)
`backend/src/modules/floorboard/floorboard.gateway.ts` allows websocket connections from any origin
(`cors: { origin: '*' }`). Restrict it to your portal domain when convenient.

## Cost (approx.)
EC2 t4g.small ~$12/month + 20 GB gp3 ~$1.6 + Amplify ~$0–5 at 10–20 users + your Neon plan.
