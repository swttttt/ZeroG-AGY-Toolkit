#!/usr/bin/env sh
# ZeroG-AGY-Toolkit installer for macOS, Linux and WSL.
#
#   ./install.sh                     install, or update an existing installation (settings and data are kept)
#   ./install.sh --restore           reinstall the most recent backup
#   ./install.sh --rollback          go back to the version that ran before the last update
#   ./install.sh --doctor [--json]   check this system and the installation, change nothing
#
# In WSL, ZeroG has to be installed where Antigravity itself runs:
#   --target windows   Antigravity runs on Windows (the usual case, also when your projects live in WSL):
#                      the package is copied to a Windows temp folder and install.ps1 runs there.
#   --target linux     Antigravity runs inside this WSL distribution (WSLg): install into ~/.gemini here.
# Without --target the installer decides from what it finds and stops when it cannot tell.
#
# Installs into ~/.gemini/config/plugins/zerog. Needs no root rights. It never edits Antigravity's
# config.json or its install folder, never touches conversations or other plugins, and keeps a
# backup of whatever it replaces in ~/.zerog/backups.
set -eu
cd "$(dirname "$0")"

ACTION=install
TARGET=auto
PASS=""
JSON=""
while [ $# -gt 0 ]; do
  case "$1" in
    --restore) PASS="--restore" ;;
    --rollback) ACTION=rollback ;;
    --doctor) ACTION=doctor ;;
    --json) JSON="--json" ;;
    --target)
      shift
      TARGET="${1:-}"
      case "$TARGET" in linux|windows) ;; *) echo "--target must be linux or windows" >&2; exit 2 ;; esac
      ;;
    --target=*)
      TARGET="${1#--target=}"
      case "$TARGET" in linux|windows) ;; *) echo "--target must be linux or windows" >&2; exit 2 ;; esac
      ;;
    -h|--help) sed -n '2,18p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1 (see ./install.sh --help)" >&2; exit 2 ;;
  esac
  shift
done

BUILT=0
if [ -f dist/zerog/zerog-manifest.json ] && [ -f dist/installer/zerog-install.mjs ]; then BUILT=1; fi

# ── WSL: install where Antigravity runs ─────────────────────────────────────
IS_WSL=0
if [ "$(uname -s)" = "Linux" ] && grep -qi microsoft /proc/version 2>/dev/null; then IS_WSL=1; fi

if [ "$IS_WSL" = "1" ]; then
  WIN_PROFILE=""
  if command -v cmd.exe >/dev/null 2>&1 && command -v wslpath >/dev/null 2>&1; then
    WIN_USERPROFILE=$(cd /mnt/c 2>/dev/null || cd /; cmd.exe /d /c "echo %USERPROFILE%" 2>/dev/null | tr -d '\r' || true)
    if [ -n "$WIN_USERPROFILE" ]; then WIN_PROFILE=$(wslpath -u "$WIN_USERPROFILE" 2>/dev/null || true); fi
  fi
  WIN_AGY=0
  if [ -n "$WIN_PROFILE" ] && { [ -d "$WIN_PROFILE/.gemini/antigravity" ] || [ -d "$WIN_PROFILE/.gemini/config" ]; }; then WIN_AGY=1; fi
  LINUX_AGY=0
  if [ -d "$HOME/.gemini/antigravity" ] || command -v antigravity >/dev/null 2>&1; then LINUX_AGY=1; fi

  if [ "$TARGET" = "auto" ]; then
    if [ "$WIN_AGY" = "1" ] && [ "$LINUX_AGY" = "0" ]; then
      echo "This is WSL, and Antigravity is installed on Windows ($WIN_USERPROFILE\\.gemini)."
      echo "ZeroG runs inside Antigravity, so it must be installed on the Windows side."
      echo "  Run it from Windows:   .\\install.ps1"
      echo "  or from here:          ./install.sh --target windows"
      echo "Projects stored in WSL keep working either way."
      exit 3
    elif [ "$WIN_AGY" = "1" ] && [ "$LINUX_AGY" = "1" ]; then
      echo "Antigravity was found both on Windows and inside this WSL distribution."
      echo "Choose where ZeroG goes: ./install.sh --target windows   or   ./install.sh --target linux"
      exit 3
    fi
    TARGET=linux
  fi

  if [ "$TARGET" = "windows" ]; then
    if [ -z "$WIN_PROFILE" ] || ! command -v powershell.exe >/dev/null 2>&1; then
      echo "Windows interop is not available here (cmd.exe / powershell.exe / wslpath). Run install.ps1 from Windows instead." >&2
      exit 1
    fi
    if [ "$BUILT" = "0" ]; then
      echo "--target windows needs a release package (dist/ is missing). Download the release zip, or build first." >&2
      exit 1
    fi
    WIN_TEMP=$(cd /mnt/c 2>/dev/null || cd /; cmd.exe /d /c "echo %TEMP%" 2>/dev/null | tr -d '\r')
    STAGE="$(wslpath -u "$WIN_TEMP")/zerog-install-$$"
    rm -rf "$STAGE"
    mkdir -p "$STAGE/dist"
    trap 'rm -rf "$STAGE"' EXIT INT TERM
    # A plain copy on the Windows drive: PowerShell refuses or slows down on \\wsl$ paths.
    cp -R dist/zerog dist/installer "$STAGE/dist/"
    cp install.ps1 uninstall.ps1 "$STAGE/"
    PS_ARGS=""
    if [ "$ACTION" = "doctor" ]; then PS_ARGS="-Doctor"; [ -n "$JSON" ] && PS_ARGS="-Doctor -Json"
    elif [ "$ACTION" = "rollback" ]; then PS_ARGS="-Rollback"
    elif [ -n "$PASS" ]; then PS_ARGS="-Restore"
    fi
    echo "Installing on the Windows side ($WIN_USERPROFILE)…"
    set +e
    # shellcheck disable=SC2086
    (cd "$STAGE" && powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$(wslpath -w "$STAGE/install.ps1")" $PS_ARGS)
    CODE=$?
    set -e
    exit $CODE
  fi

  if ! grep -qi "microsoft-standard\|wsl2" /proc/version 2>/dev/null; then
    echo "Warning: this is WSL1, which cannot run desktop apps such as Antigravity. Installing anyway, as asked." >&2
  fi
elif [ "$TARGET" = "windows" ]; then
  echo "--target windows only applies inside WSL. On Windows run install.ps1." >&2
  exit 2
fi

# ── Linux and macOS ────────────────────────────────────────────────────────
# Nothing to build (a release package, or restore/rollback/doctor): Antigravity's own runtime will do.
NODE_FALLBACK=0
if [ "$BUILT" = "1" ]; then NODE_FALLBACK=1; fi
. ./scripts/node.sh

if [ "$BUILT" = "0" ]; then
  if [ "$ACTION" != "install" ] || [ -n "$PASS" ]; then
    echo "The installer is missing (dist/installer). Run this from the release package, or build first." >&2
    exit 1
  fi
  # Only with the exact dependency versions in pnpm-lock.yaml: npm would ignore that file and fetch
  # whatever versions it resolves today. Without pnpm on PATH, corepack runs the pnpm version that
  # package.json names.
  if command -v pnpm >/dev/null 2>&1; then
    pnpm_run() { pnpm "$@"; }
  elif command -v corepack >/dev/null 2>&1; then
    pnpm_run() { corepack pnpm "$@"; }
  else
    echo "Building from source needs pnpm: https://pnpm.io/installation (or corepack, which runs the version package.json names)." >&2
    echo "The release package needs no build: https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest" >&2
    exit 1
  fi
  echo "No ready-built package here: building from source first."
  pnpm_run install --frozen-lockfile
  pnpm_run build
fi

case "$ACTION" in
  doctor) exec "$NODE" dist/installer/zerog-install.mjs doctor $JSON ;;
  rollback) exec "$NODE" dist/installer/zerog-install.mjs rollback ;;
  *) exec "$NODE" dist/installer/zerog-install.mjs install $PASS ;;
esac
