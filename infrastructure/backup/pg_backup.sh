#!/bin/sh
set -eu

: "${PGHOST:=postgres}"
: "${PGPORT:=5432}"
: "${PGDATABASE:?PGDATABASE is required}"
: "${PGUSER:?PGUSER is required}"
: "${PGPASSWORD:?PGPASSWORD is required}"
: "${BACKUP_ENCRYPTION_KEY:?BACKUP_ENCRYPTION_KEY is required}"
: "${BACKUP_DIR:=/backups}"
: "${BACKUP_RETENTION_DAYS:=14}"

case "$BACKUP_RETENTION_DAYS" in
    ''|*[!0-9]*) echo "BACKUP_RETENTION_DAYS must be a positive integer" >&2; exit 2 ;;
esac
if [ "$BACKUP_RETENTION_DAYS" -lt 1 ]; then
    echo "BACKUP_RETENTION_DAYS must be at least 1" >&2
    exit 2
fi
if [ "${#BACKUP_ENCRYPTION_KEY}" -lt 32 ]; then
    echo "BACKUP_ENCRYPTION_KEY must contain at least 32 characters" >&2
    exit 2
fi
case "$BACKUP_ENCRYPTION_KEY" in
    CHANGE_ME*) echo "Replace the sample BACKUP_ENCRYPTION_KEY before creating backups" >&2; exit 2 ;;
esac

umask 077
mkdir -p "$BACKUP_DIR"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
final="$BACKUP_DIR/urqr-${PGDATABASE}-${stamp}.sql.gz.enc"
encrypted_tmp="$final.tmp"
checksum_tmp="$final.sha256.tmp"
gzip_tmp="$BACKUP_DIR/.urqr-${stamp}.sql.gz.tmp"
raw="$BACKUP_DIR/.urqr-${stamp}.sql"
trap 'rm -f "$encrypted_tmp" "$checksum_tmp" "$gzip_tmp" "$raw"' EXIT HUP INT TERM

pg_dump --no-owner --no-privileges --host="$PGHOST" --port="$PGPORT" \
    --username="$PGUSER" --dbname="$PGDATABASE" --format=plain --file="$raw"
if [ ! -s "$raw" ]; then
    echo "pg_dump produced an empty SQL dump" >&2
    exit 1
fi
gzip -c "$raw" > "$gzip_tmp"
gzip -t "$gzip_tmp"
if [ ! -s "$gzip_tmp" ]; then
    echo "pg_dump produced an empty backup" >&2
    exit 1
fi
openssl enc -aes-256-cbc -salt -pbkdf2 -iter 600000 -md sha256 \
    -pass env:BACKUP_ENCRYPTION_KEY -in "$gzip_tmp" -out "$encrypted_tmp"
if [ ! -s "$encrypted_tmp" ]; then
    echo "encrypted backup is empty" >&2
    exit 1
fi
sha256sum "$encrypted_tmp" | awk -v name="$(basename "$final")" '{print $1 "  " name}' > "$checksum_tmp"
mv "$encrypted_tmp" "$final"
mv "$checksum_tmp" "$final.sha256"

find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'urqr-*.sql.gz.enc' -o -name 'urqr-*.sql.gz.enc.sha256' \) \
    -mtime "+$BACKUP_RETENTION_DAYS" -delete
printf 'Created encrypted backup %s (%s bytes)\n' "$final" "$(wc -c < "$final" | tr -d ' ')"
