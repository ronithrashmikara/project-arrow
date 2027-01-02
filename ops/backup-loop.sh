#!/bin/sh
set -eu
interval=${BACKUP_INTERVAL_SECONDS:-86400}
case "$interval" in
    ''|*[!0-9]*) echo "Invalid backup interval" >&2; exit 1;;
esac
if [ "$interval" -lt 60 ]; then
    echo "Set BACKUP_INTERVAL_SECONDS to at least 60." >&2
    exit 1
fi
while true; do
    if ! /bin/sh /ops/backup-once.sh; then
        echo "Backup failed; retrying at next interval." >&2
    fi
    sleep "$interval" &
    wait "$!"
done
