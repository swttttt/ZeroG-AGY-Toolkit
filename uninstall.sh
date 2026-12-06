#!/usr/bin/env sh
# ZeroG-AGY-Toolkit uninstaller for macOS, Linux and WSL.
#
#   ./uninstall.sh                     remove ZeroG, keep its settings and data
#   ./uninstall.sh --remove-data       also delete ZeroG's own settings and data
#   ./uninstall.sh --target windows    (WSL) remove the copy installed on the Windows side
#
# A backup copy of the plugin folder is always kept in ~/.orbitx/backups, and the
# "Antigravity (ZeroG)" launcher is removed on macOS if ZeroG created it.
# Your Antigravity conversations, settings, sign-in and other plugins are never touched.
set -eu
cd "$(dirname "$0")"

REMOVE=""
TARGET=linux
while [ $# -gt 0 ]; do
  case "$1" in
    --remove-data) REMOVE="--remove-data" ;;
    --target) shift; TARGET="${1:-}" ;;
    --target=*) TARGET="${1#--target=}" ;;
    -h|--help) sed -n '2,10p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done
case "$TARGET" in linux|windows) ;; *) echo "--target must be linux or windows" >&2; exit 2 ;; esac

if [ ! -f dist/installer/zerog-install.mjs ]; then
  echo "The installer is missing (dist/installer). Run this from the release package, or build first." >&2
  exit 1
fi

if [ "$TARGET" = "windows" ]; then
  if ! grep -qi microsoft /proc/version 2>/dev/null || ! command -v powershell.exe >/dev/null 2>&1 || ! command -v wslpath >/dev/null 2>&1; then
    echo "--target windows only works inside WSL with Windows interop. On Windows run uninstall.ps1." >&2
    exit 2
  fi
  WIN_TEMP=$(cd /mnt/c 2>/dev/null || cd /; cmd.exe /d /c "echo %TEMP%" 2>/dev/null | tr -d '\r')
  STAGE="$(wslpath -u "$WIN_TEMP")/zerog-uninstall-$$"
  rm -rf "$STAGE"
  mkdir -p "$STAGE/dist"
  trap 'rm -rf "$STAGE"' EXIT INT TERM
  cp -R dist/installer "$STAGE/dist/"
  cp uninstall.ps1 "$STAGE/"
  PS_ARGS=""
  if [ -n "$REMOVE" ]; then PS_ARGS="-RemoveData"; fi
  set +e
  # shellcheck disable=SC2086
  (cd "$STAGE" && powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$(wslpath -w "$STAGE/uninstall.ps1")" $PS_ARGS)
  CODE=$?
  set -e
  exit $CODE
fi

NODE_FALLBACK=1
. ./scripts/node.sh
exec "$NODE" dist/installer/zerog-install.mjs uninstall $REMOVE
