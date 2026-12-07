# Homebrew cask for ZeroG-AGY-Toolkit. This repository doubles as its tap:
#
#   brew tap swttttt/zerog https://github.com/swttttt/ZeroG-AGY-Toolkit
#   brew install --cask zerog-agy-toolkit
#
# Release assets carry the version in their name, which releases/latest/download/ cannot follow.
# So every release also publishes ZeroG-AGY-Toolkit-universal.zip: a byte-identical copy of
# ZeroG-AGY-Toolkit-v<version>-universal.zip under a name that never changes, listed in that
# release's signed SHA256SUMS.txt. Homebrew cannot pin a checksum for a moving file (version
# :latest, sha256 :no_check); ZeroG's own installer still checks every file of the package against
# its SHA-256 manifest. After this first install ZeroG updates itself (signed releases only), so
# `brew upgrade` is not needed.
cask "zerog-agy-toolkit" do
  version :latest
  sha256 :no_check

  url "https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest/download/ZeroG-AGY-Toolkit-universal.zip"
  name "ZeroG-AGY-Toolkit"
  desc "Local-first toolkit plugin for Google Antigravity"
  homepage "https://github.com/swttttt/ZeroG-AGY-Toolkit"

  # The zip holds one folder, ZeroG-AGY-Toolkit-v<version>/: give it a fixed name for the scripts below.
  preflight do
    folder = Dir.glob("#{staged_path}/ZeroG-AGY-Toolkit-v*").first
    raise "ZeroG-AGY-Toolkit: unexpected package layout" if folder.nil?

    FileUtils.mv folder, "#{staged_path}/ZeroG-AGY-Toolkit"
  end

  # Installs into the current user's Antigravity profile (~/.gemini/config/plugins/zerog), no sudo.
  installer script: {
    executable: "ZeroG-AGY-Toolkit/install.sh",
    sudo:       false,
  }

  # Removes ZeroG from that profile again; its settings and backups are kept.
  uninstall script: {
    executable: "ZeroG-AGY-Toolkit/uninstall.sh",
    sudo:       false,
  }
end
