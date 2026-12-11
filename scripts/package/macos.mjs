// macOS package: release/ZeroG-AGY-Toolkit-v<version>-macos.dmg, made with hdiutil (part of
// macOS). The disk image is the unpacked release folder, "Install ZeroG.command" at the top with a
// short README.txt (packaging/macos/README.txt) and everything install.sh needs next to it. The
// installer only reads from the image, so it runs straight from the mounted, read-only volume.
//
//   node scripts/package/macos.mjs          build it from release/ZeroG-AGY-Toolkit-v<version>-universal.zip
//   node scripts/package/macos.mjs --try    then mount it and run "Install ZeroG.command" into a throw-away profile
import { accessSync, constants, copyFileSync, existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { capture, main, packagingFile, releaseDir, remove, run, tempDir, throwawayProfile, top, tryInstall, unpackRelease, version } from './common.mjs';

const dmgName = `${top}-macos.dmg`;
const VOLUME = 'ZeroG-AGY-Toolkit';
/** @param {number} ms */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * hdiutil now and then fails with "Resource busy" on CI machines; a second try usually works.
 * @param {string[]} args
 * @param {import('node:child_process').ExecFileSyncOptions} [opts]
 */
async function hdiutil(args, opts = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return capture('hdiutil', args, opts);
    } catch (error) {
      if (attempt >= 3) throw error;
      console.warn(`[package:macos] hdiutil ${args[0]} failed (attempt ${attempt}), retrying`);
      await sleep(3000 * attempt);
    }
  }
}

await main('macos', async (say) => {
  if (process.platform !== 'darwin') throw new Error('hdiutil runs on macOS only');
  const work = tempDir('package-macos');
  const dmg = join(releaseDir, dmgName);
  try {
    const folder = await unpackRelease(join(work, 'stage'));
    writeFileSync(join(folder, 'README.txt'), packagingFile('macos/README.txt'));
    accessSync(join(folder, 'Install ZeroG.command'), constants.X_OK);

    say(`hdiutil: ${dmgName}`);
    const built = join(work, dmgName);
    await hdiutil(['create', '-volname', VOLUME, '-srcfolder', folder, '-ov', '-format', 'UDZO', built]);
    await hdiutil(['verify', built]);

    // Mount it read-only and check what a user sees.
    const mount = join(work, 'mnt');
    await hdiutil(['attach', '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', mount, built]);
    try {
      const command = join(mount, 'Install ZeroG.command');
      accessSync(command, constants.X_OK);
      accessSync(join(mount, 'install.sh'), constants.X_OK);
      if (!existsSync(join(mount, 'README.txt'))) throw new Error('README.txt is missing from the disk image');
      const manifest = JSON.parse(readFileSync(join(mount, 'dist', 'zerog', 'zerog-manifest.json'), 'utf8'));
      if (manifest.version !== version) throw new Error(`the disk image holds ZeroG ${manifest.version}, expected ${version}`);

      if (tryInstall) {
        const profile = throwawayProfile();
        try {
          say(`--try: "Install ZeroG.command" from the mounted image into ${profile.home}`);
          // No terminal on stdin: the script does not wait for Enter.
          run(command, [], { env: profile.env, stdio: ['ignore', 'inherit', 'inherit'], timeout: 300_000 });
          const got = profile.installed();
          if (got !== version) throw new Error(`the throw-away profile holds ${got ?? 'no ZeroG'}, expected ${version}`);
          say(`--try: ZeroG ${version} installed into the throw-away profile`);
        } finally {
          profile.remove();
        }
      }
    } finally {
      await hdiutil(['detach', mount, '-force']).catch(() => {});
    }

    rmSync(dmg, { force: true });
    copyFileSync(built, dmg);
    say(`release/${dmgName}  ${(statSync(dmg).size / 1024).toFixed(0)} KiB; verified, mounts read-only with "Install ZeroG.command" at the top`);
  } finally {
    remove(work);
  }
});
