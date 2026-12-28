# shellcheck shell=bash disable=SC2034
# Shared by the backup, restore and update scripts.
set -euo pipefail
umask 077
cd "$(dirname "${BASH_SOURCE[0]}")"
RESTIC_IMAGE=restic/restic:0.18.1
work="$(mktemp -d)"

setting() { sed -n "s/^$2=//p" "$1" | head -n 1; }

# Extra docker options go before "--", restic's own after it.
restic() {
  local options=()
  while [[ "$1" != -- ]]; do options+=("$1"); shift; done
  shift
  docker run --rm --env-file backup.env -v workmesh-live_restic-cache:/root/.cache/restic ${RESTIC_LOCAL_DIR:+-v "$RESTIC_LOCAL_DIR:/repository"} "${options[@]}" "$RESTIC_IMAGE" "$@"
}
