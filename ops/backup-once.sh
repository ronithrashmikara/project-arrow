#!/bin/sh
set -eu
umask 077
: "${PGDATABASE:?Set PGDATABASE}"
backup_dir=${BACKUP_DIR:-/backups}
mkdir -p "$backup_dir"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
partial=$(mktemp "$backup_dir/arrow-$stamp-XXXXXX")
trap 'rm -f "$partial"' EXIT HUP INT TERM

pg_dump --format=custom --file="$partial" "$PGDATABASE"
pg_restore --list "$partial" >/dev/null
archive="$partial.dump"
mv "$partial" "$archive"
trap - EXIT HUP INT TERM
printf 'Backup written: %s\n' "$archive"
