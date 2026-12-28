#!/usr/bin/env bash
# Puts the version tagged "live" on this server. Goes back to the one before if it does not start.
source "$(dirname "$0")/common.sh"
trap 'rm -rf "$work"' EXIT

tell() {
  local ping; ping="$(setting .env DEPLOY_PING_URL)"
  [[ -z "$ping" ]] || curl -fsS --max-time 20 "$ping$1" >/dev/null || true
}

start() { docker compose build && docker compose up -d --wait --wait-timeout 300; }

# Everything sits in one function, because the update replaces this file while it runs.
main() {
  exec 9> .deploy.lock
  flock -n 9 || exit 0
  git fetch --quiet origin +refs/heads/main:refs/remotes/origin/main +refs/tags/live:refs/tags/live
  local target current
  target="$(git rev-parse 'live^{commit}')"
  current="$(git rev-parse HEAD)"
  [[ "$target" != "$current" ]] || exit 0
  [[ "$target" != "$(cat .deploy-failed 2>/dev/null || true)" ]] || exit 0
  git merge-base --is-ancestor "$target" origin/main || { echo "Refused ${target::7}. It is not on main." >&2; exit 1; }

  ./backup.sh
  git checkout --quiet --detach "$target"
  if start; then
    rm -f .deploy-failed
    docker image prune -f >/dev/null
    tell ''
    echo "Now live: ${target::7}"
    exit 0
  fi
  echo "$target" > .deploy-failed
  echo "${target::7} did not start. Going back to ${current::7}." >&2
  git checkout --quiet --detach "$current"
  start || echo 'The version before did not start either. Look at: docker compose logs' >&2
  tell /fail
  exit 1
}
main
