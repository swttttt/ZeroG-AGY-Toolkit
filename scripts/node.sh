# Sourced by install.sh and uninstall.sh: sets NODE to a Node.js 22.13+ runtime.
#
# Without Node.js on PATH, a ready-built package can use the runtime Antigravity ships for its
# own sidecars (Electron run as plain Node with ELECTRON_RUN_AS_NODE=1). Antigravity is only
# read, never changed. Set NODE_FALLBACK=1 first when that fallback is acceptable.
NODE=""

node_ok() {
  "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=13)?0:1)' >/dev/null 2>&1
}

if command -v node >/dev/null 2>&1 && node_ok node; then
  NODE=node
elif [ "${NODE_FALLBACK:-0}" = "1" ]; then
  ELECTRON_RUN_AS_NODE=1
  export ELECTRON_RUN_AS_NODE
  case "$(uname -s)" in
    Darwin)
      for APP in "/Applications/Antigravity.app" "$HOME/Applications/Antigravity.app"; do
        [ -d "$APP" ] || continue
        BIN=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$APP/Contents/Info.plist" 2>/dev/null || true)
        if [ -n "$BIN" ] && [ -x "$APP/Contents/MacOS/$BIN" ] && node_ok "$APP/Contents/MacOS/$BIN"; then
          NODE="$APP/Contents/MacOS/$BIN"
          break
        fi
      done
      ;;
    Linux)
      # The launcher on PATH is a script inside the app folder (…/bin/antigravity); the runtime sits two levels up.
      CANDIDATES="/usr/share/antigravity/antigravity /opt/Antigravity/antigravity /opt/antigravity/antigravity"
      if command -v antigravity >/dev/null 2>&1; then
        LAUNCHER=$(readlink -f "$(command -v antigravity)" 2>/dev/null || true)
        if [ -n "$LAUNCHER" ]; then CANDIDATES="$(dirname "$(dirname "$LAUNCHER")")/antigravity $CANDIDATES"; fi
      fi
      for BIN in $CANDIDATES; do
        if [ -f "$BIN" ] && [ -x "$BIN" ] && node_ok "$BIN"; then NODE="$BIN"; break; fi
      done
      ;;
  esac
  if [ -n "$NODE" ]; then
    echo "Node.js 22.13+ was not found; using Antigravity's own runtime ($NODE)."
  else
    unset ELECTRON_RUN_AS_NODE
  fi
fi

if [ -z "$NODE" ]; then
  echo "Node.js 22.13 or newer is required: https://nodejs.org" >&2
  exit 1
fi
