# Rankbit pilot deployment

## Local API

Use Node 24 and MongoDB 8. Install dependencies with `npm ci`. Set the API environment variables in an ignored file such as `backend/.env.local`.

```dotenv
NODE_ENV=development
PORT=3001
FRONTEND_ORIGINS=http://127.0.0.1:5173
MONGODB_URI=mongodb://127.0.0.1:27017/rankbit_pilot
MONGODB_DB=rankbit_pilot
RANKBIT_DATA_DIR=data
```

```powershell
node backend/import.mjs --validate-only
node --env-file=backend/.env.local backend/import.mjs
node --env-file=backend/.env.local backend/index.mjs
```

Start the frontend in another shell. Use 127.0.0.1 for both origins so cookies are same-site.

```powershell
$env:VITE_API_BASE_URL = 'http://127.0.0.1:3001'
npm.cmd run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Run the database integration tests against a dedicated disposable Mongo test database with the `RANKBIT_TEST_MONGODB_URI` environment variable set.

## Receive the dataset on the existing EC2 instance

Run this from the repository root on Windows. Use the existing Ubuntu SSH host and private key path. Keep the private key outside this repository and verify the SSH host key against the AWS console before trusting it.

```powershell
Set-Location C:\Users\Arun\Documents\rankbit_portal
$ec2 = 'ubuntu@YOUR_EC2_PUBLIC_DNS'
$key = "$env:USERPROFILE\.ssh\YOUR_EC2_KEY.pem"
ssh -i $key $ec2 'umask 077; mkdir -p "$HOME/rankbit-incoming/data"'
scp -i $key -r .\data\assets .\data\data_final "${ec2}:rankbit-incoming/data/"
```

On EC2, use an authorized read-only Git credential for the private repository. Keep the repo and the live dataset separate. Initialize the service account before installing the dataset.

```bash
sudo apt-get update
sudo apt-get install -y nginx certbot python3-certbot-nginx rsync
sudo install -d -o "$USER" -g "$(id -gn)" -m 0755 /opt/rankbit
git clone git@github.com:Pedagon-Labs/rankbit_portal.git /opt/rankbit
cd /opt/rankbit
bash backend/deploy/install.sh
```

If Node is installed only through NVM, install the existing Node 24 binary in `/usr/local/bin/node` so systemd can run it as the dedicated service user. Run installation commands from a shell with the Node 24 npm on its PATH.

The first install creates the environment template and stops for MongoDB configuration. Confirm MongoDB listens on `127.0.0.1:27017` with authorization enabled. Run `bash backend/deploy/configure-mongo.sh MONGODB_ADMIN_USERNAME` to create the application user and write the protected service configuration. It prompts on EC2 for the existing admin password. If the application account already exists, set its URI with `sudoedit /etc/rankbit/backend.env` instead. To create the account manually using the existing MongoDB administrator, create a database-scoped `readWrite` account on `rankbit` if one does not exist. Run `db.createUser({user:"rankbit",pwd:passwordPrompt(),roles:[{role:"readWrite",db:"rankbit"}]})` in the `rankbit` database. Set its URL-encoded password and the final origin using `sudoedit /etc/rankbit/backend.env`.

```bash
sudo install -d -o root -g rankbit -m 0750 /var/lib/rankbit/data
sudo rsync -a --chown=root:rankbit --chmod=D750,F640 "$HOME/rankbit-incoming/data/" /var/lib/rankbit/data/
cd /opt/rankbit
npm ci --omit=dev
sudo -u rankbit node --env-file=/etc/rankbit/backend.env backend/import.mjs
bash backend/deploy/install.sh
curl --fail http://127.0.0.1:3001/health
```

The import validates all image references and WebP signatures before writing. It upserts by stable question ID. Run imports during maintenance to avoid serving a mix of old and new question data. The existing dataset should report 106 papers, 8,022 questions, 86 chapters, 3,760 referenced images and 43 holds.

Point `api.rankbit.in` at the existing EC2 instance. Allow inbound 80 and 443 on the existing security group and retain your restricted SSH rule. Keep 3001 and 27017 private. Set the DNS record to DNS-only for certificate issuance. Keep it DNS-only with the supplied IP rate-limit configuration.

```bash
sudo certbot --nginx -d api.rankbit.in --redirect
sudo certbot renew --dry-run
curl --fail https://api.rankbit.in/health
sudo journalctl -u rankbit-api -n 50 --no-pager
```

## Connect Cloudflare Pages

Set the production build command to `npm run build`, output to `dist`, and `VITE_API_BASE_URL=https://api.rankbit.in`. Use the custom domain `app.rankbit.in` and redeploy after the API health check passes. The production cookie is host-only, HttpOnly, Secure and SameSite=Lax. The frontend and API must share the `rankbit.in` site for this cookie configuration. Keep the sample-data preview on its existing separate build configuration. Razorpay Test Mode is documented in [RAZORPAY.md](./RAZORPAY.md). It grants no real paid access.

Outside the assessment UI, review still requires a completed assessment containing the question. An active timed exam prevents the API from serving keys for the questions in that exam. Use test accounts to check registration, trial activation, exam reload, cross-account attempt isolation, grading, and reports before inviting students. Existing browser-only demo progress is not migrated.

Deploy the API before the frontend so the attempt-scoped question route is available to the new frontend. The route uses MongoDB's existing `_id` indexes for ownership and question lookups. The nginx config enables gzip for JSON responses of at least 1 KiB. Check the deployed HTTPS server returns `Content-Encoding: gzip` and `Vary: Accept-Encoding` on a large authenticated JSON response.

The current API DNS and rate-limit setup expects direct traffic. If enabling Cloudflare caching later, use a separately configured asset origin for the immutable, already-public WebP question images. Preserve original bytes and verify the URL changes if an asset is replaced. Keep private assets behind their existing authorization checks and bypass edge caching for `/api/*`, including question prompts, answer reviews, reports and student records. Keep the API origin's `private, no-store` response header and avoid edge TTL rules that override it.

For updates, pull a tested Git revision in `/opt/rankbit`, run `npm ci --omit=dev`, and restart `rankbit-api`. Keep a MongoDB backup and a copy of the imported dataset before replacing it. To roll back application code, check out the previous deployed commit and restart after installing that revision's dependencies. Restore database backups separately only when needed.
