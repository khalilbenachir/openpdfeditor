#!/bin/sh
# Postgres backup to R2: one compressed custom-format dump, kept BACKUP_KEEP_DAYS.
#   backup.sh          one backup now
#   backup.sh --loop   one backup a day at BACKUP_HOUR_UTC (the container's default)
# Reports each run to a Sentry cron monitor when SENTRY_CRON_URL is set, so a
# missed or failed backup sends an alert.
set -eu

checkin() {
	[ -n "${SENTRY_CRON_URL:-}" ] || return 0
	wget -q -O /dev/null "${SENTRY_CRON_URL}?status=$1" || true
}

once() {
	name="postgres/ope-$(date -u +%Y%m%d-%H%M%S).dump"
	checkin in_progress
	if pg_dump -Fc -Z 6 | rclone rcat "r2:${BACKUP_BUCKET}/${name}"; then
		size=$(rclone size --json "r2:${BACKUP_BUCKET}/${name}" | sed 's/.*"bytes":\([0-9]*\).*/\1/')
		if [ "${size:-0}" -lt 1024 ]; then
			echo "backup ${name} is only ${size} bytes" >&2
			checkin error
			return 1
		fi
		rclone delete --min-age "${BACKUP_KEEP_DAYS:-14}d" "r2:${BACKUP_BUCKET}/postgres/"
		echo "backup ok: ${name} (${size} bytes)"
		checkin ok
	else
		echo "backup failed" >&2
		checkin error
		return 1
	fi
}

if [ "${1:-}" != "--loop" ]; then
	once
	exit
fi

last=""
while true; do
	today=$(date -u +%Y-%m-%d)
	hour=$(date -u +%H | sed 's/^0//')
	if [ "$hour" -ge "${BACKUP_HOUR_UTC:-3}" ] && [ "$last" != "$today" ]; then
		once || true
		last="$today"
	fi
	sleep 300
done
