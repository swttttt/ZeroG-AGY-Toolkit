// Linux package: release/ZeroG-AGY-Toolkit-v<version>-linux.deb (architecture "all"), made with
// dpkg-deb. It puts the release folder in /opt/zerog-agy-toolkit and two commands in /usr/bin:
//
//   zerog-agy-install     installs or updates ZeroG for the user who runs it (install.sh)
//   zerog-agy-uninstall   takes it out of that user's profile again (uninstall.sh)
//
// The package's own scripts never write into anyone's home folder: postinst only says to run
// zerog-agy-install. ZeroG then updates itself in the user's profile; the files in /opt are only
// the installer's source and change with the package.
//
//   node scripts/package/linux.mjs          build it from release/ZeroG-AGY-Toolkit-v<version>-universal.zip
//   node scripts/package/linux.mjs --try    then install it (sudo dpkg -i), run zerog-agy-install into a
//                                           throw-away profile, uninstall, and remove the package again
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { capture, main, packagingFile, releaseDir, remove, run, tempDir, throwawayProfile, top, tryInstall, unpackRelease, updateRepo, version } from './common.mjs';

const debName = `${top}-linux.deb`;
const PACKAGE = 'zerog-agy-toolkit';
const OPT = `/opt/${PACKAGE}`;
// Debian sorts "~" before anything, so 1.2.0~beta.1 comes before 1.2.0 (a "-" would mean a Debian revision).
const debVersion = version.replace('-', '~');

/**
 * @param {string} cmd
 * @param {string[]} args
 */
const works = (cmd, args) => {
  try {
    run(cmd, args, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

await main('linux', async (say) => {
  if (process.platform === 'win32' || !works('dpkg-deb', ['--version'])) throw new Error('dpkg-deb is needed (Debian, Ubuntu)');
  const work = tempDir('package-linux');
  const deb = join(releaseDir, debName);
  try {
    const folder = await unpackRelease(join(work, 'unpacked'));
    const pkgRoot = join(work, 'root');
    mkdirSync(join(pkgRoot, 'opt'), { recursive: true });
    renameSync(folder, join(pkgRoot, 'opt', PACKAGE));
    mkdirSync(join(pkgRoot, 'usr', 'bin'), { recursive: true });
    for (const cmd of ['zerog-agy-install', 'zerog-agy-uninstall']) {
      writeFileSync(join(pkgRoot, 'usr', 'bin', cmd), packagingFile(`linux/${cmd}`));
      chmodSync(join(pkgRoot, 'usr', 'bin', cmd), 0o755);
    }

    // Owned by root (--root-owner-group); folders 0755, files 0644, programs 0755, whatever the umask.
    let bytes = 0;
    /** @param {string} dir */
    const normalize = (dir) => {
      chmodSync(dir, 0o755);
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) normalize(p);
        else {
          const st = statSync(p);
          bytes += st.size;
          chmodSync(p, st.mode & 0o111 ? 0o755 : 0o644);
        }
      }
    };
    normalize(pkgRoot);

    const debian = join(pkgRoot, 'DEBIAN');
    mkdirSync(debian, { mode: 0o755 });
    const homepage = `https://github.com/${updateRepo || 'swttttt/ZeroG-AGY-Toolkit'}`;
    const control = [
      `Package: ${PACKAGE}`,
      `Version: ${debVersion}`,
      'Architecture: all',
      'Maintainer: swttttt <185377857+swttttt@users.noreply.github.com>',
      `Installed-Size: ${Math.ceil(bytes / 1024)}`,
      'Section: devel',
      'Priority: optional',
      `Homepage: ${homepage}`,
      'Description: ZeroG-AGY-Toolkit, a local-first toolkit plugin for Google Antigravity',
      ` Puts the ZeroG-AGY-Toolkit release in ${OPT}. Each user then runs`,
      ' zerog-agy-install (without sudo) to add ZeroG to their own Antigravity',
      ' profile, and zerog-agy-uninstall to take it out again. The package itself',
      ' never writes into home folders. ZeroG updates itself from signed releases.',
      '',
    ].join('\n');
    writeFileSync(join(debian, 'control'), control);
    writeFileSync(join(debian, 'postinst'), packagingFile('linux/postinst'));
    chmodSync(join(debian, 'postinst'), 0o755);

    say(`dpkg-deb: ${debName} (${PACKAGE} ${debVersion})`);
    const built = join(work, debName);
    // xz: readable by every dpkg still in use (Ubuntu's default, zstd, is not).
    run('dpkg-deb', ['-Zxz', '--root-owner-group', '--build', pkgRoot, built]);

    // Read it back: the fields, and the files with their owners and modes.
    const fields = capture('dpkg-deb', ['--field', built, 'Package', 'Version', 'Architecture']);
    for (const want of [`Package: ${PACKAGE}`, `Version: ${debVersion}`, 'Architecture: all']) {
      if (!fields.includes(want)) throw new Error(`${debName}: control field missing (${want})`);
    }
    const contents = capture('dpkg-deb', ['--contents', built]).split('\n').filter(Boolean);
    /** @param {string} path */
    const entry = (path) => contents.find((l) => l.endsWith(` .${path}`));
    /** @type {[path: string, mode: string][]} */
    const expected = [
      [`${OPT}/install.sh`, '-rwxr-xr-x'],
      [`${OPT}/uninstall.sh`, '-rwxr-xr-x'],
      [`${OPT}/dist/zerog/zerog-manifest.json`, '-rw-r--r--'],
      ['/usr/bin/zerog-agy-install', '-rwxr-xr-x'],
      ['/usr/bin/zerog-agy-uninstall', '-rwxr-xr-x'],
    ];
    for (const [path, mode] of expected) {
      const line = entry(path);
      if (!line?.startsWith(`${mode} root/root `)) throw new Error(`${debName}: ${path} is missing or not ${mode} root/root (${line ?? 'absent'})`);
    }
    if (contents.some((l) => !/ root\/root /.test(l))) throw new Error(`${debName}: files not owned by root`);
    if (contents.some((l) => / \.\/(home|root)\//.test(l))) throw new Error(`${debName}: writes into a home folder`);

    rmSync(deb, { force: true });
    copyFileSync(built, deb);
    say(`release/${debName}  ${(statSync(deb).size / 1024).toFixed(0)} KiB, ${contents.length} entries, owned by root`);
  } finally {
    remove(work);
  }

  if (tryInstall) {
    if (!works('sudo', ['-n', 'true'])) {
      say('--try skipped: installing a .deb needs passwordless sudo (CI has it)');
      return;
    }
    const profile = throwawayProfile();
    try {
      say(`--try: sudo dpkg -i ${debName}, then zerog-agy-install into ${profile.home}`);
      run('sudo', ['dpkg', '-i', deb]);
      if (!existsSync(join(OPT, 'install.sh'))) throw new Error(`${OPT}/install.sh is missing after dpkg -i`);
      run('zerog-agy-install', [], { env: profile.env, timeout: 300_000 });
      const got = profile.installed();
      if (got !== version) throw new Error(`the throw-away profile holds ${got ?? 'no ZeroG'}, expected ${version}`);
      run('zerog-agy-install', ['--doctor'], { env: profile.env, timeout: 120_000 });
      run('zerog-agy-uninstall', [], { env: profile.env, timeout: 120_000 });
      if (profile.installed()) throw new Error('zerog-agy-uninstall left ZeroG in the profile');
      say(`--try: installed ${version} from the package, checked, uninstalled`);
    } finally {
      try {
        run('sudo', ['dpkg', '-r', PACKAGE]);
      } catch {
        console.warn(`[package:linux] could not remove the ${PACKAGE} package again`);
      }
      profile.remove();
    }
    if (existsSync(OPT)) throw new Error(`${OPT} is still there after dpkg -r`);
    say('--try: package removed again');
  }
});
