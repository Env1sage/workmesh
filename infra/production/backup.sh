#!/usr/bin/env bash
# Saves the database and all files, encrypted, to another location. Keeps 30 days.
source "$(dirname "$0")/common.sh"
trap 'rm -rf "$work"' EXIT

restic -- cat config >/dev/null 2>&1 || restic -- init
docker compose exec -T postgres pg_dump -U workmesh -Fc workmesh > "$work/database.dump"
# --host keeps every day in one series. Restic would otherwise name each after its container.
restic -v "$work:/backup/database:ro" -v workmesh-live_uploads:/backup/files:ro -- backup --host workmesh /backup
restic -- forget --host workmesh --keep-daily 30 --prune
restic -- check --read-data-subset=5%

ping="$(setting backup.env BACKUP_PING_URL)"
[[ -z "$ping" ]] || curl -fsS --max-time 20 "$ping" >/dev/null
echo "Backup finished $(date -u +%FT%TZ)"
