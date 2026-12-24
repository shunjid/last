#!/bin/zsh
set -u

APP_DIR="${0:A:h:h}"
APP_NAME="last"
PORT=4123
URL="http://last.localhost"

log() { print -r -- "[last-init] $*"; }
die() { log "ERROR: $*"; exit 1; }

for tool in node npm pm2 curl lsof; do
  command -v "$tool" >/dev/null || die "$tool not found on PATH, run scripts/setup.sh"
done

cd "$APP_DIR" || die "app dir not found: $APP_DIR"

inside_app() {
  local app_pid p
  app_pid=$(pm2 pid "$APP_NAME" 2>/dev/null | tail -1)
  [[ -z "$app_pid" || "$app_pid" == 0 ]] && return 1
  p=$$
  while (( p > 1 )); do
    [[ "$p" == "$app_pid" ]] && return 0
    p=$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ')
    [[ -z "$p" ]] && return 1
  done
  return 1
}

DETACHED_LOG=/tmp/last-init.log
if [[ "${1:-}" == "--detached" ]]; then
  sleep 5
elif inside_app; then
  nohup "${0:A}" --detached >"$DETACHED_LOG" 2>&1 </dev/null &!
  log "running inside LAST, restarting detached in 5s; the page will drop for a few seconds"
  log "progress: $DETACHED_LOG"
  exit 0
fi

CLAUDE_SETTINGS="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/settings.json"
if [[ -f "$CLAUDE_SETTINGS" ]]; then
  count=0
  while IFS= read -r -d '' pair; do
    export "$pair"
    (( count++ ))
  done < <(node -e 'const e=require(process.argv[1]).env??{};for(const[k,v]of Object.entries(e))process.stdout.write(`${k}=${v}\0`)' "$CLAUDE_SETTINGS")
  log "exported $count env vars from $CLAUDE_SETTINGS"
fi

if [[ ! -f node_modules/.package-lock.json || package-lock.json -nt node_modules/.package-lock.json ]]; then
  log "installing dependencies"
  npm ci >/tmp/last-init-build.log 2>&1 || die "npm ci failed, see /tmp/last-init-build.log"
fi

if [[ ! -f .next/BUILD_ID ]] || [[ -n "$(find src public package.json package-lock.json next.config.ts -newer .next/BUILD_ID 2>/dev/null | head -1)" ]]; then
  log "building app"
  npm run build >/tmp/last-init-build.log 2>&1 || die "build failed, see /tmp/last-init-build.log"
else
  log "build is up to date"
fi

pm2 delete "$APP_NAME" >/dev/null 2>&1

for i in {1..10}; do
  holder=$(lsof -nP -tiTCP:$PORT -sTCP:LISTEN 2>/dev/null)
  [[ -z "$holder" ]] && break
  sleep 1
done
[[ -z "$holder" ]] || die "port $PORT is held by pid(s) ${holder//$'\n'/ }, stop them and run again"

log "starting app under pm2"
pm2 start npm --name "$APP_NAME" --cwd "$APP_DIR" -- start >/dev/null || die "pm2 start failed"
pm2 save >/dev/null 2>&1
chmod 700 "${PM2_HOME:-$HOME/.pm2}"

log "waiting for app"
for i in {1..30}; do
  code=$(curl --noproxy '*' -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/")
  [[ "$code" == "200" ]] && break
  sleep 1
done
[[ "$code" == "200" ]] || die "app did not come up on 127.0.0.1:$PORT (pm2 logs $APP_NAME)"

code=$(curl --noproxy '*' --resolve last.localhost:80:127.0.0.1 -s -o /dev/null -w '%{http_code}' "$URL/")
[[ "$code" == "200" ]] || die "app is up at http://127.0.0.1:$PORT but $URL returned $code (check: sudo brew services list)"

print
print "  LAST is up -> go to $URL"
print
