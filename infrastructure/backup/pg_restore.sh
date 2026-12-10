#!/bin/sh
set -eu

: "${PGHOST:?PGHOST is required}"
: "${PGPORT:=5432}"
: "${PGDATABASE:?PGDATABASE is required}"
: "${PGUSER:?PGUSER is required}"
: "${PGPASSWORD:?PGPASSWORD is required}"
: "${BACKUP_ENCRYPTION_KEY:?BACKUP_ENCRYPTION_KEY is required}"
: "${RESTORE_CONFIRM:?Set RESTORE_CONFIRM=I_UNDERSTAND to restore into the selected database}"

if [ "$RESTORE_CONFIRM" != "I_UNDERSTAND" ]; then
    echo "RESTORE_CONFIRM must equal I_UNDERSTAND" >&2
    exit 2
fi
if [ "$#" -ne 1 ] || [ ! -f "$1" ]; then
    echo "Usage: RESTORE_CONFIRM=I_UNDERSTAND $0 /path/to/backup.sql.gz.enc" >&2
    exit 2
fi
if [ "${#BACKUP_ENCRYPTION_KEY}" -lt 32 ]; then
    echo "BACKUP_ENCRYPTION_KEY must contain at least 32 characters" >&2
    exit 2
fi
case "$BACKUP_ENCRYPTION_KEY" in
    CHANGE_ME*) echo "Replace the sample BACKUP_ENCRYPTION_KEY before restoring backups" >&2; exit 2 ;;
esac

archive=$1
checksum="$archive.sha256"
if [ ! -s "$checksum" ]; then
    echo "Backup checksum file is missing: $checksum" >&2
    exit 1
fi
expected=$(awk 'NR == 1 {print $1}' "$checksum")
actual=$(sha256sum "$archive" | awk '{print $1}')
if [ -z "$expected" ] || [ "$actual" != "$expected" ]; then
    echo "Encrypted backup checksum does not match" >&2
    exit 1
fi

umask 077
compressed=$(mktemp "${TMPDIR:-/tmp}/urqr-restore.XXXXXX")
sql=$(mktemp "${TMPDIR:-/tmp}/urqr-restore.XXXXXX")
trap 'rm -f "$compressed" "$sql"' EXIT HUP INT TERM
openssl enc -d -aes-256-cbc -salt -pbkdf2 -iter 600000 -md sha256 \
    -pass env:BACKUP_ENCRYPTION_KEY -in "$archive" -out "$compressed"
gzip -t "$compressed"
gzip -dc "$compressed" > "$sql"
if [ ! -s "$sql" ]; then
    echo "Decrypted SQL backup is empty" >&2
    exit 1
fi
psql --host="$PGHOST" --port="$PGPORT" --username="$PGUSER" --dbname="$PGDATABASE" \
    --single-transaction --set=ON_ERROR_STOP=1 --file="$sql"
printf 'Restored encrypted backup into %s@%s:%s/%s\n' "$PGUSER" "$PGHOST" "$PGPORT" "$PGDATABASE"
