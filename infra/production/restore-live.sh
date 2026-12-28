#!/usr/bin/env bash
# Replaces everything on this server with a backup. Run: ./restore-live.sh [snapshot id]
source "$(dirname "$0")/common.sh"
trap 'rm -rf "$work"' EXIT
snapshot="${1:-latest}"

restic -- snapshots --host workmesh
read -r -p "This replaces all live data with backup \"$snapshot\". Type RESTORE to go on: " answer
[[ "$answer" == RESTORE ]] || { echo 'Nothing changed.'; exit 1; }

docker compose stop caddy web api
docker compose up -d --wait postgres
restic -v "$work:/restore/backup/database" -v workmesh-live_uploads:/restore/backup/files -- restore "$snapshot" --host workmesh --target /restore
docker compose exec -T postgres dropdb -U workmesh --force workmesh
docker compose exec -T postgres createdb -U workmesh workmesh
docker compose exec -T postgres pg_restore -U workmesh -d workmesh --no-owner --exit-on-error < "$work/database.dump"
docker compose up -d --wait caddy
echo 'Restored. Sign in and check a few clients.'
