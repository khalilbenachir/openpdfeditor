#!/bin/sh
# Restore a backup from R2. Lists the backups when called without a name.
#   restore.sh                                    list
#   restore.sh postgres/ope-20270101-030000.dump  restore into $PGDATABASE
#   RESTORE_DB=ope_check restore.sh <name>        restore into a scratch database (a drill)
set -eu
if [ -z "${1:-}" ]; then
	rclone lsl "r2:${BACKUP_BUCKET}/postgres/"
	exit
fi
db="${RESTORE_DB:-$PGDATABASE}"
if [ "$db" != "$PGDATABASE" ]; then
	psql -d postgres -c "DROP DATABASE IF EXISTS \"$db\"" -c "CREATE DATABASE \"$db\""
fi
rclone cat "r2:${BACKUP_BUCKET}/$1" | pg_restore --clean --if-exists --no-owner -d "$db"
echo "restored $1 into $db"
psql -d "$db" -c "SELECT count(*) AS users FROM users" 2>/dev/null || true
