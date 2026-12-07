#!/bin/sh
# ZeroG-AGY-Toolkit for macOS: double-click this file in Finder to install ZeroG, or to update it.
# Terminal opens and runs install.sh from this folder for the current user; no administrator
# password is needed. Arguments go on to install.sh (see ./install.sh --help).
cd "$(dirname "$0")" || exit 1
/bin/sh ./install.sh "$@"
code=$?
echo
if [ "$code" -eq 0 ]; then
  echo "ZeroG-AGY-Toolkit is installed. In Antigravity open Customizations and turn on the ZeroG-AGY-Toolkit plugin and its sidecar."
else
  echo "The installer stopped with exit code $code. See docs/TROUBLESHOOTING.md in this folder."
fi
# Keep the Terminal window open until the result has been read.
if [ -t 0 ]; then
  printf 'Press Enter to close this window. '
  read -r _ || true
fi
exit "$code"
