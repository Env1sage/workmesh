#!/usr/bin/env bash
# Writes the two secret files once, with new random passwords. Run: ./make-env.sh work.cranberrydesign.com
set -euo pipefail
cd "$(dirname "$0")"
address="${1:?Give the web address, such as work.cranberrydesign.com}"
[[ "$address" =~ ^[A-Za-z0-9.:-]+$ ]] || { echo 'Give only the address, without https://' >&2; exit 1; }
if [[ -e .env || -e api.env || -e backup.env ]]; then echo 'The secret files already exist. Nothing changed.' >&2; exit 1; fi
umask 077
cat > .env <<EOF
SITE_ADDRESS=$address
POSTGRES_PASSWORD=$(openssl rand -hex 24)
# Optional. A page that warns you when an update fails.
DEPLOY_PING_URL=
EOF
cat > api.env <<EOF
WEB_ORIGIN=https://$address
DATA_KEY=$(openssl rand -base64 32)
# Fill these in from Amazon SES.
SMTP_URL=
MAIL_FROM=
AWS_REGION=ap-south-1
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
MAIL_BUCKET=
# Set to true only when Cloudflare is in front and the firewall lets in nobody else.
BEHIND_CLOUDFLARE=false
EOF
cat > backup.env <<EOF
RESTIC_PASSWORD=$(openssl rand -base64 32)
# For example s3:https://s3.ap-southeast-1.amazonaws.com/your-backup-bucket
RESTIC_REPOSITORY=
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
# Optional. A page that warns you when a day passes without a backup.
BACKUP_PING_URL=
EOF
echo 'Wrote .env, api.env and backup.env.'
echo 'Now copy DATA_KEY and RESTIC_PASSWORD into the password vault. Without them a backup cannot be read.'
