#!/usr/bin/env bash
# Runs deploy.sh against a throwaway repository, with stand-ins for Docker and the backup.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
box="$(mktemp -d)"
trap 'rm -rf "$box"' EXIT
export GIT_CONFIG_GLOBAL="$box/gitconfig" BOX="$box" PATH="$box/bin:$PATH"
git config --global user.name test; git config --global user.email test@example.com; git config --global init.defaultBranch main

mkdir "$box/bin"
cat > "$box/bin/docker" <<'EOF'
#!/usr/bin/env bash
echo "$(cat version) $*" >> "$BOX/calls"
[[ "$2" != "$(cat breaks)" ]]
EOF
chmod +x "$box/bin/docker"

git init -q "$box/dev"
cd "$box/dev"
mkdir -p infra/production
cp "$here/deploy.sh" "$here/common.sh" infra/production/
# shellcheck disable=SC2016
printf '#!/usr/bin/env bash\necho backup >> "$BOX/calls"\n' > infra/production/backup.sh
chmod +x infra/production/*.sh
printf '.env\n.deploy*\n' > .gitignore
version() { echo "$1" > infra/production/version; echo "${2:-nothing}" > infra/production/breaks; git add -A; git commit -qm "$1"; }
live() { git tag -f live >/dev/null; }

version one; live
git clone -q "$box/dev" "$box/server"
touch "$box/server/infra/production/.env"
deploy() { : > "$box/calls"; "$box/server/infra/production/deploy.sh" >/dev/null 2>&1; }
running() { cat "$box/server/infra/production/version"; }
expect() { [[ "$2" == "$3" ]] || { echo "FAILED: $1. Expected \"$3\", got \"$2\"." >&2; exit 1; }; echo "ok: $1"; }

deploy; expect 'does nothing when already up to date' "$(wc -l < "$box/calls" | tr -d ' ')" 0
version two; deploy; expect 'ignores main until it is approved' "$(running)" one
live; deploy; expect 'puts an approved version live' "$(running)" two
expect 'backs up first' "$(head -n 1 "$box/calls")" backup
version three build; live
if deploy; then code=0; else code=1; fi
expect 'reports a version that does not build' "$code" 1
expect 'goes back when a version does not build' "$(running)" two
deploy; expect 'does not retry a failed version' "$(wc -l < "$box/calls" | tr -d ' ')" 0
version four compose; sed -i 's/compose/up/' infra/production/breaks; git commit -qam four; live
if deploy; then code=0; else code=1; fi
expect 'goes back when a version does not start' "$code $(running)" '1 two'
expect 'starts the version before again' "$(tail -n 1 "$box/calls" | cut -d' ' -f1-3)" 'two compose up'
version five; live; deploy; expect 'takes the next good version' "$(running)" five
git switch -qc feature/sneaky; version six; live
if deploy; then code=0; else code=1; fi
expect 'refuses a version that is not on main' "$code $(running)" '1 five'
