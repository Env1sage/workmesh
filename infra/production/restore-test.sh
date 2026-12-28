#!/usr/bin/env bash
# Proves the latest backup can be restored, without touching the live system. Run before launch and every quarter.
source "$(dirname "$0")/common.sh"
name="workmesh-restore-test-$$"
trap 'docker rm -f "$name" >/dev/null 2>&1 || true; docker volume rm "$name" >/dev/null 2>&1 || true; rm -rf "$work"' EXIT

docker volume create "$name" >/dev/null
restic -v "$name:/restore" -- restore latest --host workmesh --target /restore
docker run -d --name "$name" --network none -e POSTGRES_USER=workmesh -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=workmesh -v "$name:/restore:ro" postgres:18.7-alpine >/dev/null
for _ in {1..60}; do docker exec "$name" pg_isready -q -h 127.0.0.1 -U workmesh && break; sleep 1; done
docker exec "$name" pg_restore -U workmesh -d workmesh --no-owner --exit-on-error /restore/backup/database/database.dump

ask() { docker exec -i "$name" psql -U workmesh -d workmesh -tA; }
people="$(ask <<< 'SELECT count(*) FROM "Person"')"
tasks="$(ask <<< 'SELECT count(*) FROM "Task"')"
[[ "$people" -gt 0 ]] || { echo 'FAILED: the backup has no people in it.' >&2; exit 1; }
ask > "$work/wanted" <<'SQL'
SELECT id FROM "DesignFile" UNION SELECT id FROM "Reference" UNION SELECT id FROM "Contract" UNION SELECT id FROM "StaffDocument"
UNION SELECT "cvId" FROM "Candidate" WHERE "cvId" IS NOT NULL UNION SELECT "fileId" FROM "MailAttachment"
SQL
docker exec "$name" ls /restore/backup/files | sort > "$work/found"
missing="$(sort "$work/wanted" | comm -23 - "$work/found" | wc -l)"
[[ "$missing" -eq 0 ]] || { echo "FAILED: $missing files are missing from the backup." >&2; exit 1; }
echo "PASSED: restored $people people, $tasks tasks and $(wc -l < "$work/wanted") files on $(date -u +%F)."
