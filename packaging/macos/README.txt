ZeroG-AGY-Toolkit for macOS
===========================

1. Double-click "Install ZeroG.command". Terminal opens and installs ZeroG into
   your own Antigravity profile (~/.gemini/config/plugins/zerog). No administrator
   password is needed, and Antigravity can keep running.

   If macOS says the file cannot be opened because it is from an unidentified
   developer: Control-click it and choose Open, then Open again. On macOS 15 and
   later: System Settings > Privacy & Security > "Open Anyway".

2. In Antigravity open Customizations and turn on the ZeroG-AGY-Toolkit plugin
   and its sidecar.

3. Eject this disk image. ZeroG updates itself from now on (signed releases only).

In Terminal, from this folder:
  ./install.sh --doctor     check this Mac and the installation, change nothing
  ./uninstall.sh            remove ZeroG again (its settings are kept)

More: docs/INSTALL.md, docs/UNINSTALL.md and docs/TROUBLESHOOTING.md in this folder,
or https://github.com/swttttt/ZeroG-AGY-Toolkit
