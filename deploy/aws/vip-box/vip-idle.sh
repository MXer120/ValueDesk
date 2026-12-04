#!/bin/bash
# The VIP box powers itself off when nobody uses it (owner 2026-12-04: "make the vip box only start when someone is
# using it"). Run every minute by vip-idle.timer, as root. Server 1's API starts it again on demand
# (apps/server/src/ops/vipBox.ts, GET /api/vs/vip/wake); the web waits for it (apps/web/src/copy/vipWake.ts).
#
# Powers off only when ALL hold, else does nothing:
#   - /etc/valuedesk/vip-idle.on exists (the switch; without it this only logs what it would do)
#   - /run/vip-keep-awake does not exist (a manual hold: `sudo touch /run/vip-keep-awake`, gone at the next boot)
#   - up at least IDLE_MIN minutes (a woken box gets time to be used)
#   - both executors (VIP 8800, test 8799) answer /health with 0 unfinished algos (running, paused or practice bots,
#     algo orders) and 0 active copies; an executor that does not answer counts as busy
#   - no user request reached Caddy in IDLE_MIN minutes (/var/log/caddy/vip-access.log; health and the dev page's
#     internal stats are not logged, Caddyfile log_skip)
#   - nobody is logged in
# The instance's shutdown behaviour must be "stop" (not terminate): see README.md.
set -u
IDLE_MIN=${IDLE_MIN:-30}
LOG=/var/log/caddy/vip-access.log
say() { logger -t vip-idle "$*"; }

[ -e /run/vip-keep-awake ] && exit 0
up_s=$(cut -d. -f1 /proc/uptime)
[ "$up_s" -lt $((IDLE_MIN * 60)) ] && exit 0

for unit in valuedesk-executor-vip:8800 valuedesk-executor-test:8799; do
  name=${unit%%:*}; port=${unit##*:}
  systemctl is-active --quiet "$name" || continue
  h=$(curl -s -m 5 --limit-rate 2M "http://127.0.0.1:$port/api/copy/v1/health") || { say "busy: $name does not answer"; exit 0; }
  algos=$(printf '%s' "$h" | grep -o '"algos":[0-9]*' | cut -d: -f2)
  active=$(printf '%s' "$h" | grep -o '"active":[0-9]*' | cut -d: -f2)
  if [ -z "$algos" ] || [ -z "$active" ]; then say "busy: $name health unreadable"; exit 0; fi
  if [ "$algos" -gt 0 ] || [ "$active" -gt 0 ]; then exit 0; fi
done

if [ -e "$LOG" ]; then
  age=$(( $(date +%s) - $(stat -c %Y "$LOG") ))
  [ "$age" -lt $((IDLE_MIN * 60)) ] && exit 0
fi
[ -n "$(who)" ] && exit 0

if [ ! -e /etc/valuedesk/vip-idle.on ]; then
  say "idle (would power off; switch /etc/valuedesk/vip-idle.on is off)"
  exit 0
fi
say "idle for ${IDLE_MIN} min, nothing running: powering off (server 1 starts it on demand)"
systemctl poweroff
