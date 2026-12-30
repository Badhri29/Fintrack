#!/usr/bin/env bash
set -euo pipefail

# Automated Encrypted MySQL Backup for FinTrack
# Usage: BACKUP_PASSPHRASE="..." DB_PASSWORD="..." ./backup-encrypted.sh

BACKUP_DIR="${BACKUP_DIR:-/var/backups/fintrack}"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3307}"
DB_NAME="${DB_NAME:-finance_monitoring_shadow}"
DB_USER="${DB_USER:-finance_monitoring}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
STAMP="$(date +%Y%m%d_%H%M%S)"
OUT_FILE="${BACKUP_DIR}/fintrack_${STAMP}.sql.gz.gpg"

if [[ -z "${BACKUP_PASSPHRASE:-}" || -z "${DB_PASSWORD:-}" ]]; then
  echo "ERROR: BACKUP_PASSPHRASE and DB_PASSWORD environment variables are required." >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

MYSQL_PWD="$DB_PASSWORD" mysqldump \
  --host="$DB_HOST" \
  --port="$DB_PORT" \
  --user="$DB_USER" \
  --single-transaction \
  --routines \
  --triggers \
  --set-gtid-purged=OFF \
  "$DB_NAME" \
  | gzip -9 \
  | gpg --batch --yes --passphrase "$BACKUP_PASSPHRASE" --symmetric --cipher-algo AES256 -o "$OUT_FILE"

chmod 600 "$OUT_FILE"
sha256sum "$OUT_FILE" > "${OUT_FILE}.sha256"
find "$BACKUP_DIR" -name "fintrack_*.sql.gz.gpg*" -mtime +"$RETENTION_DAYS" -delete

echo "Encrypted backup created: $OUT_FILE"
