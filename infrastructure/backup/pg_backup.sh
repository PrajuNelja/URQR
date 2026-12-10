#!/bin/sh
set -eu

: "${PGHOST:=postgres}"
: "${PGPORT:=5432}"
: "${PGDATABASE:?PGDATABASE is required}"
: "${PGUSER:?PGUSER is required}"
: "${PGPASSWORD:?PGPASSWORD is required}"
: "${BACKUP_DIR:=/backups}"
: "${BACKUP_RETENTION_DAYS:=14}"

case "$BACKUP_RETENTION_DAYS" in
    ''|*[!0-9]*) echo "BACKUP_RETENTION_DAYS must be a positive integer" >&2; exit 2 ;;
esac
if [ "$BACKUP_RETENTION_DAYS" -lt 1 ]; then
    echo "BACKUP_RETENTION_DAYS must be at least 1" >&2
    exit 2
fi

umask 077
mkdir -p "$BACKUP_DIR"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
final="$BACKUP_DIR/urqr-${PGDATABASE}-${stamp}.sql.gz"
temporary="$final.tmp"
raw="$final.sql"
trap 'rm -f "$temporary" "$raw"' EXIT HUP INT TERM

pg_dump --no-owner --no-privileges --host="$PGHOST" --port="$PGPORT" \
    --username="$PGUSER" --dbname="$PGDATABASE" --format=plain --file="$raw"
if [ ! -s "$raw" ]; then
    echo "pg_dump produced an empty SQL dump" >&2
    exit 1
fi
gzip -c "$raw" > "$temporary"
gzip -t "$temporary"
if [ ! -s "$temporary" ]; then
    echo "pg_dump produced an empty backup" >&2
    exit 1
fi
mv "$temporary" "$final"

find "$BACKUP_DIR" -maxdepth 1 -type f -name 'urqr-*.sql.gz' \
    -mtime "+$BACKUP_RETENTION_DAYS" -delete
printf 'Created %s (%s bytes)\n' "$final" "$(wc -c < "$final" | tr -d ' ')"
