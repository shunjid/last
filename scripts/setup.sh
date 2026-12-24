#!/bin/zsh
set -eu

APP_DIR="${0:A:h:h}"
LAUNCHER="$HOME/bin/last-init"
AGENT_DIR="$HOME/Library/LaunchAgents"
AGENT="$AGENT_DIR/com.last.init.plist"
BEGIN_MARK="# BEGIN last"
END_MARK="# END last"

log() { print -r -- "[setup] $*"; }
die() { log "ERROR: $*"; exit 1; }

[[ "$(uname)" == "Darwin" ]] || die "this setup is for macOS only"
command -v brew >/dev/null || die "Homebrew is required: https://brew.sh"
command -v node >/dev/null || die "Node.js 20.9 or newer is required"
node -e 'const[a,b]=process.versions.node.split(".").map(Number);process.exit(a>20||(a===20&&b>=9)?0:1)' ||
  die "Node.js 20.9 or newer is required, found $(node -v)"

command -v caddy >/dev/null || brew install caddy
command -v pm2 >/dev/null || npm install -g pm2

CADDYFILE="$(brew --prefix)/etc/Caddyfile"
mkdir -p "${CADDYFILE:h}"
touch "$CADDYFILE"

begins=$(grep -cxF "$BEGIN_MARK" "$CADDYFILE" || true)
ends=$(grep -cxF "$END_MARK" "$CADDYFILE" || true)
[[ "$begins" == "$ends" ]] || die "unbalanced '$BEGIN_MARK' / '$END_MARK' markers in $CADDYFILE"

others=$(awk -v b="$BEGIN_MARK" -v e="$END_MARK" '$0==b{skip=1} !skip{print} $0==e{skip=0}' "$CADDYFILE")

if print -r -- "$others" | grep -qE '^[[:space:]]*(http://)?last\.localhost([^a-zA-Z0-9.-]|$)'; then
  log "$CADDYFILE already has its own last.localhost site, leaving it as is"
else
  candidate=$(mktemp "$CADDYFILE.XXXXXX")
  {
    [[ -z "$others" ]] || print -r -- "$others"$'\n'
    print -r -- "$BEGIN_MARK
http://last.localhost {
	bind 127.0.0.1 ::1
	@self header Origin http://last.localhost
	request_header @self Origin http://127.0.0.1:4123
	reverse_proxy 127.0.0.1:4123 {
		header_up Host 127.0.0.1:4123
	}
}
$END_MARK"
  } >"$candidate"
  if ! caddy validate --config "$candidate" --adapter caddyfile >/dev/null 2>&1; then
    rm -f "$candidate"
    die "the new Caddyfile does not validate, $CADDYFILE is unchanged"
  fi
  cat "$candidate" >"$CADDYFILE"
  rm -f "$candidate"
  log "wrote the last.localhost site to $CADDYFILE"
fi

if pgrep -qf "caddy run"; then
  caddy reload --config "$CADDYFILE" --adapter caddyfile >/dev/null 2>&1 ||
    die "caddy reload failed, run: caddy reload --config $CADDYFILE"
else
  log "starting caddy, sudo is needed to listen on port 80"
  sudo brew services start caddy
fi

node_bin="${$(node -p 'process.execPath'):h}"
global_bin="$(npm prefix -g)/bin"
brew_bin="$(brew --prefix)/bin"

mkdir -p "${LAUNCHER:h}"
wrapper="#!/bin/zsh
export PATH=${(q)node_bin}:${(q)global_bin}:${(q)brew_bin}:\"\$PATH\"
exec ${(q)APP_DIR}/scripts/last-init.sh \"\$@\""
if [[ -e "$LAUNCHER" || -L "$LAUNCHER" ]] && [[ "$(<"$LAUNCHER")" != "$wrapper" ]]; then
  backup="$LAUNCHER.bak.$(date +%Y%m%d%H%M%S)"
  mv "$LAUNCHER" "$backup"
  log "moved the old $LAUNCHER to $backup"
fi
print -r -- "$wrapper" >"$LAUNCHER"
chmod +x "$LAUNCHER"

mkdir -p "$AGENT_DIR"
existing=$(grep -lF "<string>$LAUNCHER</string>" "$AGENT_DIR"/*.plist(N) /dev/null | grep -vxF "$AGENT" || true)
if [[ -n "$existing" ]]; then
  log "a login agent already runs $LAUNCHER, not adding another: $existing"
else
  cat >"$AGENT" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>AbandonProcessGroup</key>
	<true/>
	<key>Label</key>
	<string>com.last.init</string>
	<key>ProgramArguments</key>
	<array>
		<string>$LAUNCHER</string>
	</array>
	<key>RunAtLoad</key>
	<true/>
	<key>StandardErrorPath</key>
	<string>/tmp/last-init.log</string>
	<key>StandardOutPath</key>
	<string>/tmp/last-init.log</string>
</dict>
</plist>
PLIST
  log "installed $AGENT, it runs at your next login"
fi

"$LAUNCHER"
