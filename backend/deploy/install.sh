#!/usr/bin/env bash
set -euo pipefail

cd /opt/rankbit
command -v node >/dev/null
systemctl is-active --quiet mongod
if ! id rankbit >/dev/null 2>&1; then
  sudo useradd --system --home-dir /var/lib/rankbit --no-create-home --shell /usr/sbin/nologin rankbit
fi
sudo install -d -o root -g rankbit -m 0750 /etc/rankbit
sudo install -d -o root -g rankbit -m 0750 /var/lib/rankbit
if ! sudo test -f /etc/rankbit/backend.env; then
  sudo install -o root -g rankbit -m 0640 backend/.env.example /etc/rankbit/backend.env
  echo 'Set the real MongoDB connection in /etc/rankbit/backend.env and rerun.'
  exit 1
fi
if sudo grep -q REPLACE_URL_ENCODED_PASSWORD /etc/rankbit/backend.env; then
  echo 'Replace the MongoDB password placeholder in /etc/rankbit/backend.env.'
  exit 1
fi
npm ci --omit=dev
sudo install -o root -g root -m 0644 backend/deploy/rankbit-api.service /etc/systemd/system/rankbit-api.service
sudo install -o root -g root -m 0644 backend/deploy/nginx.conf /etc/nginx/sites-available/rankbit-api
sudo ln -sfn /etc/nginx/sites-available/rankbit-api /etc/nginx/sites-enabled/rankbit-api
sudo nginx -t
sudo systemctl daemon-reload
sudo systemctl enable rankbit-api
sudo systemctl restart rankbit-api
sudo systemctl reload nginx