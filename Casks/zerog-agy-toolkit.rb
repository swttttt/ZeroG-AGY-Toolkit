# Homebrew cask for ZeroG-AGY-Toolkit. This repository doubles as its tap:
#
#   brew tap swttttt/zerog https://github.com/swttttt/ZeroG-AGY-Toolkit
#   brew install --cask zerog-agy-toolkit
#
# Pinned to one release: version and sha256 below are that release's
# ZeroG-AGY-Toolkit-v<version>-universal.zip and its SHA-256 as listed in the release's signed
# SHA256SUMS.txt. A maintainer sets both with `node scripts/cask.mjs <version>` after a release is
# published; the script takes the checksum only once the list's Ed25519 signature verifies with
# the release key in keys/ (CONTRIBUTING.md, Releases). So Homebrew installs exactly the signed bytes,
# and ZeroG's installer then checks every file against the package's own manifest. The cask may lag
# behind the newest release: after this first install ZeroG updates itself (signed releases only),
# so `brew upgrade` is not needed. Betas are not offered through Homebrew.
cask "zerog-agy-toolkit" do
  version "0.6.11"
  sha256 "63d83ff419de4440c9c0591200d4b51eb2cb827096114b62caba72377d646cef"

  url "https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/download/v#{version}/ZeroG-AGY-Toolkit-v#{version}-universal.zip"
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
