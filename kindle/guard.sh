#!/bin/sh
# SushiPad guard: keeps SushiPad as the Kindle's default app.
#  - After USB drive mode ends (the user storage has been back for 10 s): if the SushiPad
#    daemon is gone, restart only the daemon, then bring SushiPad to the front.
#  - Right after boot, bring SushiPad to the front again in case the stock Home covered it.
# It never runs the full launcher: that force-closes every Mesquite window, which kills the
# Kindle's own reopen of SushiPad after USB ("The selected application could not be started").
# It never reacts to a missing daemon while USB is connecting: entering USB drive mode kills
# the daemon a moment before the storage disappears.
# Runs from RAM with cwd / so it never holds /mnt/us open (USB drive mode needs it free).
# Remove /mnt/us/kindlepad/autostart.enabled to stop all of this.
cd / || exit 1
APP="app://com.sushionaroll.kindlepad"
BASE=/mnt/us/kindlepad
FLAG=$BASE/autostart.enabled
LAUNCHER=/mnt/us/documents/Apps/SushiPad.sh
RUNTIME=/var/tmp/kp_runtime
LOG=/var/tmp/kp_guard.log
TRIES=/var/tmp/kp_guard_restarts
MAX_TRIES=3          # daemon restarts allowed per window, so a broken build cannot loop forever
WINDOW=600           # seconds

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*" >> "$LOG"; }
storage_ok() { [ -f "$LAUNCHER" ]; }
daemon_ok() { pgrep -f "/var/tmp/kp_daemon.lua" >/dev/null 2>&1; }
daemon_answers() { curl -s --max-time 1 http://127.0.0.1:47840/api/ping 2>/dev/null | grep -q '"ok":true'; }
launcher_running() { pgrep -f "Apps/SushiPad.sh" >/dev/null 2>&1; }
save_log() { cp -f "$LOG" "$BASE/diag_guard.log" 2>/dev/null; cp -f /var/tmp/kp_boot.log "$BASE/diag_boot.log" 2>/dev/null; }
front() { lipc-set-prop com.lab126.appmgrd start "$APP" >/dev/null 2>&1; }

# Same daemon start as the launcher's step 4, without touching Mesquite or anything else.
start_daemon() {
    now=$(date +%s)
    recent=0
    [ -f "$TRIES" ] && recent=$(awk -v cut=$((now - WINDOW)) '$1 > cut' "$TRIES" | wc -l)
    if [ "$recent" -ge "$MAX_TRIES" ]; then
        log "daemon restart skipped: $recent restarts in the last ${WINDOW}s"
        return 1
    fi
    echo "$now" >> "$TRIES"
    cp -f "$BASE/daemon.lua" /var/tmp/kp_daemon.lua || return 1
    cp -f "$BASE/control.lua" /var/tmp/kp_control.lua 2>/dev/null
    cp -f "$BASE/native_controls.lua" /var/tmp/kp_native_controls.lua 2>/dev/null
    LD_LIBRARY_PATH="$RUNTIME/libs" nohup "$RUNTIME/luajit" /var/tmp/kp_daemon.lua >/var/tmp/kp_daemon.log 2>&1 &
    i=0
    while [ "$i" -lt 25 ]; do
        daemon_answers && return 0
        i=$((i + 1))
        usleep 200000 2>/dev/null || sleep 1
    done
    return 1
}

UPTIME=$(cut -d. -f1 /proc/uptime 2>/dev/null)
log "guard started (uptime ${UPTIME:-?}s)"
save_log

# Boot: the stock Home can come up after the boot launcher has opened SushiPad.
if [ -n "$UPTIME" ] && [ "$UPTIME" -lt 240 ] && [ -f "$FLAG" ]; then
    (
        cd /
        sleep 25; front
        sleep 30; front
        echo "$(date '+%Y-%m-%d %H:%M:%S') boot re-front done" >> "$LOG"
    ) &
fi

storage_was_ok=1
while true; do
    sleep 3
    if ! storage_ok; then
        if [ "$storage_was_ok" = 1 ]; then
            daemon_ok && d=alive || d=gone
            log "user storage unavailable (USB drive mode); daemon $d"
        fi
        storage_was_ok=0
        continue
    fi
    if [ ! -f "$FLAG" ] || launcher_running; then
        storage_was_ok=1
        continue
    fi
    if [ "$storage_was_ok" = 0 ]; then
        storage_was_ok=1
        # Debounce, and let the Kindle finish its own reopen of the last app first.
        sleep 10
        storage_ok || { storage_was_ok=0; continue; }
        if daemon_ok; then
            log "storage back after USB; daemon alive"
        elif start_daemon; then
            log "storage back after USB; daemon restarted"
        else
            log "storage back after USB; daemon did not come back (see /var/tmp/kp_daemon.log)"
        fi
        front
        log "SushiPad brought to front"
        save_log
    fi
done
