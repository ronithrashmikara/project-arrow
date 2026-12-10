#!/bin/sh
set -eu
if [ "$#" -ne 2 ]; then
    echo "Usage: restore-test.sh ARCHIVE NEW_DATABASE" >&2
    exit 1
fi
archive=$1
database=$2
case "$database" in
    arrow_restore_*) ;;
    *) echo "Restore target must start with arrow_restore_." >&2; exit 1;;
esac
if [ ! -f "$archive" ]; then
    echo "Backup archive was not found." >&2
    exit 1
fi
pg_restore --list "$archive" >/dev/null
# This fails if the target database already exists; nothing is overwritten.
createdb --maintenance-db=postgres "$database"
pg_restore --exit-on-error --single-transaction --no-owner --no-acl --dbname="$database" "$archive"
psql --dbname="$database" --set=ON_ERROR_STOP=1     --command="SELECT 'hotels' AS table_name, COUNT(*) FROM public.hotels UNION ALL
               SELECT 'emission_factors', COUNT(*) FROM public.emission_factors UNION ALL
               SELECT 'peer_groups', COUNT(*) FROM public.peer_groups UNION ALL
               SELECT 'user_roles', COUNT(*) FROM public.user_roles UNION ALL
               SELECT 'audit_logs', COUNT(*) FROM public.audit_logs;"
printf 'Restore completed in %s\n' "$database"
