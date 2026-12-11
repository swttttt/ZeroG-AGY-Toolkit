// Windows package: release/ZeroG-AGY-Toolkit-v<version>-windows-setup.exe, a self-extracting
// package made with IExpress (iexpress.exe, part of Windows). It holds the release zip and
// packaging/windows/setup.cmd. Started, it unpacks both into a temp folder; setup.cmd unpacks the
// zip there and runs "Install ZeroG.cmd" (install.ps1 for the current user), and IExpress deletes
// the temp folder afterwards. No administrator rights, no reboot, nothing registered in Windows.
//
//   node scripts/package/windows.mjs          build it from release/ZeroG-AGY-Toolkit-v<version>-universal.zip
//   node scripts/package/windows.mjs --try    then run it quietly (/Q) into a throw-away profile
//
// setup.exe /Q runs the install without the final key press; /C /T:<folder> only unpacks.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { main, packagingFile, releaseDir, releaseZip, remove, run, tempDir, throwawayProfile, top, tryInstall, version } from './common.mjs';

const exeName = `${top}-windows-setup.exe`;
/** @param {Buffer} buf */
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
/** @param {number} ms */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await main('windows', async (say) => {
  if (process.platform !== 'win32') throw new Error('IExpress runs on Windows only');
  const iexpress = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'iexpress.exe');
  if (!existsSync(iexpress)) throw new Error(`${iexpress} not found`);
  const zip = releaseZip();

  const work = tempDir('package-windows');
  try {
    // IExpress keeps no folders, so the payload is two flat files: the zip and the script that unpacks it.
    const stage = join(work, 'stage');
    const out = join(work, 'out');
    for (const dir of [stage, out]) mkdirSync(dir, { recursive: true });
    writeFileSync(join(stage, 'payload.zip'), zip);
    writeFileSync(join(stage, 'setup.cmd'), packagingFile('windows/setup.cmd', '\r\n'));
    const target = join(out, exeName);
    const sed = join(work, 'zerog.sed');
    const strings = {
      InstallPrompt: '',
      DisplayLicense: '',
      FinishMessage: '',
      TargetName: target,
      FriendlyName: `ZeroG-AGY-Toolkit ${version}`,
      // cmd /d: no AutoRun commands. .\setup.cmd: cmd does not look in the current folder when
      // NoDefaultCurrentDirectoryInExePath is set. Quiet runs (setup.exe /Q) skip the final key press.
      AppLaunched: 'cmd.exe /d /c .\\setup.cmd',
      PostInstallCmd: '<None>',
      AdminQuietInstCmd: 'cmd.exe /d /c .\\setup.cmd /nopause',
      UserQuietInstCmd: 'cmd.exe /d /c .\\setup.cmd /nopause',
      FILE0: '"setup.cmd"',
      FILE1: '"payload.zip"',
    };
    const lines = [
      '[Version]',
      'Class=IEXPRESS',
      'SEDVersion=3',
      '[Options]',
      'PackagePurpose=InstallApp',
      'ShowInstallProgramWindow=0',
      'HideExtractAnimation=1',
      'UseLongFileName=1',
      'InsideCompressed=0',
      'CAB_FixedSize=0',
      'CAB_ResvCodeSigning=0',
      // N: never reboot (and so never ask for the rights a reboot needs).
      'RebootMode=N',
      ...['InstallPrompt', 'DisplayLicense', 'FinishMessage', 'TargetName', 'FriendlyName', 'AppLaunched', 'PostInstallCmd', 'AdminQuietInstCmd', 'UserQuietInstCmd'].map((k) => `${k}=%${k}%`),
      'SourceFiles=SourceFiles',
      '[Strings]',
      ...Object.entries(strings).map(([k, v]) => `${k}=${v}`),
      '[SourceFiles]',
      `SourceFiles0=${stage}\\`,
      '[SourceFiles0]',
      '%FILE0%=',
      '%FILE1%=',
    ];
    const text = `${lines.join('\r\n')}\r\n`;
    // eslint-disable-next-line no-control-regex
    if (/[^\x20-\x7e\r\n]/.test(text)) throw new Error(`IExpress needs plain ASCII paths: ${work}`);
    writeFileSync(sed, text, 'latin1');

    say(`IExpress: ${exeName}`);
    run(iexpress, ['/N', '/Q', sed], { cwd: work, timeout: 300_000 });
    for (let i = 0; i < 120 && !existsSync(target); i++) await sleep(500);
    if (!existsSync(target)) throw new Error(`IExpress did not write ${exeName}`);
    const exe = readFileSync(target);
    if (exe.subarray(0, 2).toString('latin1') !== 'MZ' || exe.length < zip.length / 2) throw new Error(`${exeName} does not look like a Windows program (${exe.length} bytes)`);

    // Unpack it again (/C /T: extracts without running anything) and compare the payload byte for byte.
    const check = join(work, 'check');
    run(target, ['/C', `/T:${check}`, '/Q'], { timeout: 120_000 });
    for (let i = 0; i < 60 && !existsSync(join(check, 'payload.zip')); i++) await sleep(500);
    if (!existsSync(join(check, 'payload.zip')) || sha(readFileSync(join(check, 'payload.zip'))) !== sha(zip)) throw new Error(`${exeName} does not unpack to the release zip`);
    if (!readFileSync(join(check, 'setup.cmd')).equals(packagingFile('windows/setup.cmd', '\r\n'))) throw new Error(`${exeName} does not unpack setup.cmd`);

    copyFileSync(target, join(releaseDir, exeName));
    say(`release/${exeName}  ${(statSync(target).size / 1024).toFixed(0)} KiB; unpacks to the release zip and setup.cmd`);
  } finally {
    remove(work);
  }

  if (tryInstall) {
    const profile = throwawayProfile();
    try {
      say(`--try: ${exeName} /Q into ${profile.home}`);
      run(join(releaseDir, exeName), ['/Q'], { env: profile.env, timeout: 300_000 });
      const got = profile.installed();
      if (got !== version) throw new Error(`after ${exeName} /Q the throw-away profile holds ${got ?? 'no ZeroG'}, expected ${version}`);
      say(`--try: ZeroG ${version} installed into the throw-away profile`);
    } finally {
      profile.remove();
    }
  }
});
