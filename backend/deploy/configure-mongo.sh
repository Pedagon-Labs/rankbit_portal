#!/usr/bin/env bash
set -euo pipefail
umask 077

admin=${1:?Usage: bash backend/deploy/configure-mongo.sh MONGODB_ADMIN_USERNAME}
auth_db=${2:-admin}
scratch=$(mktemp -d)
trap 'rm -f -- "$scratch/create-user.js" "$scratch/backend.env"; rmdir -- "$scratch"' EXIT
password=$(openssl rand -hex 32)
cat >"$scratch/create-user.js" <<EOF
const database = db.getSiblingDB("rankbit");
if (database.getUser("rankbit") !== null) {
  throw new Error("The rankbit MongoDB user already exists. Set its URI in /etc/rankbit/backend.env.");
}
database.createUser({user:"rankbit",pwd:"$password",roles:[{role:"readWrite",db:"rankbit"}]});
EOF
cat >"$scratch/backend.env" <<EOF
NODE_ENV=production
PORT=3001
FRONTEND_ORIGINS=https://app.rankbit.in
MONGODB_URI=mongodb://rankbit:$password@127.0.0.1:27017/rankbit?authSource=rankbit
MONGODB_DB=rankbit
RANKBIT_DATA_DIR=/var/lib/rankbit/data
EOF
mongosh --quiet --host 127.0.0.1 --username "$admin" --authenticationDatabase "$auth_db" --file "$scratch/create-user.js" --password
sudo install -o root -g rankbit -m 0640 "$scratch/backend.env" /etc/rankbit/backend.env
echo 'Rankbit MongoDB user and service configuration created.'