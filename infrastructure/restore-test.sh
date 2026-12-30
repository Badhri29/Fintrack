#!/usr/bin/env bash
set -euo pipefail

# Automated Backup Restore Verification Script
# Usage: BACKUP_PASSPHRASE="..." DB_ADMIN_USER="root" DB_ADMIN_PASS="..." ./restore-test.sh /var/backups/fintrack/fintrack_xxx.sql.gz.gpg

BACKUP_FILE="${1:-}"
if [[ -z "$BACKUP_FILE" || ! -f "$BACKUP_FILE" ]]; then
  echo "Usage: $0 <path-to-encrypted-backup.sql.gz.gpg>" >&2
  exit 1
fi

sha256sum -c "${BACKUP_FILE}.sha256"

TEST_DB="fintrack_restore_verify_$(date +%s)"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3307}"

MYSQL_PWD="$DB_ADMIN_PASS" mysql -h "$DB_HOST" -P "$DB_PORT" -u "$DB_ADMIN_USER" -e "CREATE DATABASE \`${TEST_DB}\`;"
trap 'MYSQL_PWD="$DB_ADMIN_PASS" mysql -h "$DB_HOST" -P "$DB_PORT" -u "$DB_ADMIN_USER" -e "DROP DATABASE IF EXISTS \`${TEST_DB}\`;"' EXIT

gpg --batch --yes --passphrase "$BACKUP_PASSPHRASE" --decrypt "$BACKUP_FILE" \
  | gunzip \
  | MYSQL_PWD="$DB_ADMIN_PASS" mysql -h "$DB_HOST" -P "$DB_PORT" -u "$DB_ADMIN_USER" "$TEST_DB"

USER_COUNT=$(MYSQL_PWD="$DB_ADMIN_PASS" mysql -N -s -h "$DB_HOST" -P "$DB_PORT" -u "$DB_ADMIN_USER" -e "SELECT COUNT(*) FROM \`${TEST_DB}\`.users;")
echo "Restore verification PASSED. Verified users rows: $USER_COUNT"
