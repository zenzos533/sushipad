#!/bin/sh
# SushiPad guard: keeps SushiPad as the Kindle's default app.
#  - After USB drive mode ends (the user storage has been back for 10 s), bring SushiPad back:
#    re-front it if its daemon survived, otherwise relaunch it.
#  - Right after boot, bring SushiPad to the front again in case the stock Home covered it.
# It never relaunches just because the daemon is gone: entering USB drive mode kills the
# daemon a moment before the storage disappears, and relaunching then blocks USB mode.
# Runs from RAM with cwd / so it never holds /mnt/us open (USB drive mode needs it free).
# Remove /mnt/us/kindlepad/autostart.enabled to stop all of this.
cd / || exit 1
APP="app://com.sushionaroll.kindlepad"
FLAG=/mnt/us/kindlepad/autostart.enabled
LAUNCHER=/mnt/us/documents/Apps/SushiPad.sh
LOG=/var/tmp/kp_guard.log
TRIES=/var/tmp/kp_guard_relaunches
MAX_TRIES=3          # relaunches allowed per window, so a broken build cannot loop forever
WINDOW=600           # seconds

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*" >> "$LOG"; }
storage_ok() { [ -f "$LAUNCHER" ]; }
daemon_ok() { pgrep -f "/var/tmp/kp_daemon.lua" >/dev/null 2>&1; }
launcher_running() { pgrep -f "Apps/SushiPad.sh" >/dev/null 2>&1; }
save_log() { cp -f "$LOG" /mnt/us/kindlepad/diag_guard.log 2>/dev/null; cp -f /var/tmp/kp_boot.log /mnt/us/kindlepad/diag_boot.log 2>/dev/null; }

relaunch() {
    now=$(date +%s)
    recent=0
    if [ -f "$TRIES" ]; then
        recent=$(awk -v cut=$((now - WINDOW)) '$1 > cut' "$TRIES" | wc -l)
    fi
    if [ "$recent" -ge "$MAX_TRIES" ]; then
        log "relaunch skipped ($1): $recent relaunches in the last ${WINDOW}s"
        save_log
        return 1
    fi
    echo "$now" >> "$TRIES"
    log "relaunching SushiPad: $1"
    save_log
    # The launcher replaces this guard with a fresh one.
    nohup sh "$LAUNCHER" >/var/tmp/kp_guard_launch.log 2>&1 &
    exit 0
}

UPTIME=$(cut -d. -f1 /proc/uptime 2>/dev/null)
log "guard started (uptime ${UPTIME:-?}s)"
save_log

# Boot: the stock Home can come up after the boot launcher has opened SushiPad.
if [ -n "$UPTIME" ] && [ "$UPTIME" -lt 240 ] && [ -f "$FLAG" ]; then
    (
        cd /
        sleep 25; lipc-set-prop com.lab126.appmgrd start "$APP" >/dev/null 2>&1
        sleep 30; lipc-set-prop com.lab126.appmgrd start "$APP" >/dev/null 2>&1
        echo "$(date '+%Y-%m-%d %H:%M:%S') boot re-front done" >> "$LOG"
    ) &
fi

storage_was_ok=1
while true; do
    sleep 3
    if ! storage_ok; then
        [ "$storage_was_ok" = 1 ] && log "user storage unavailable (USB drive mode)"
        storage_was_ok=0
        continue
    fi
    if [ ! -f "$FLAG" ] || launcher_running; then
        storage_was_ok=1
        continue
    fi
    if [ "$storage_was_ok" = 0 ]; then
        storage_was_ok=1
        # Debounce: act only once the storage has stayed mounted for 10 s.
        sleep 10
        storage_ok || { storage_was_ok=0; continue; }
        if daemon_ok; then
            log "user storage is back after USB; daemon alive, re-fronting SushiPad"
            save_log
            lipc-set-prop com.lab126.appmgrd start "$APP" >/dev/null 2>&1
        else
            relaunch "user storage is back after USB; daemon gone"
        fi
    fi
done
