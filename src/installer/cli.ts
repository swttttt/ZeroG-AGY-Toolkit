// dist/installer/zerog-install.mjs — run by install.ps1 / install.sh / uninstall.*.
//
//   node dist/installer/zerog-install.mjs install [--restore] [--source <dir>]
//   node dist/installer/zerog-install.mjs uninstall [--remove-data]
//   node dist/installer/zerog-install.mjs rollback
//   node dist/installer/zerog-install.mjs doctor [--json]
//   node dist/installer/zerog-install.mjs version
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { doctor, ENABLE_HINT, install, InstallError, latestBackup, locations, PRODUCT, rollback, tilde, uninstall, verifyInstalled } from './lib.js';

declare const __ORBITX_VERSION__: string;
const VERSION = typeof __ORBITX_VERSION__ === 'string' ? __ORBITX_VERSION__ : '0.0.0-dev';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const [command = 'help', ...rest] = process.argv.slice(2);
const flags = new Set(rest.filter((a) => a.startsWith('--')));
const option = (name: string) => {
  const i = rest.indexOf(name);
  return i >= 0 ? rest[i + 1] : undefined;
};

async function main(): Promise<number> {
  const loc = locations();
  switch (command) {
    case 'install': {
      let source = option('--source') ? resolve(option('--source')!) : join(root, 'dist', 'orbitx');
      if (flags.has('--restore')) {
        const backup = await latestBackup(loc);
        if (!backup) throw new InstallError('NO_BACKUP', `no backup found in ${loc.backups}`);
        source = backup;
        console.log(`Restoring ${source}`);
      }
      const result = await install({ source, loc, ...(flags.has('--no-verify') ? {} : { verify: verifyInstalled }) });
      if (result.mode === 'fresh') console.log(`\n${ENABLE_HINT}`);
      return result.switched === 'rolled-back' ? 2 : 0;
    }
    case 'uninstall': {
      await uninstall({ loc, removeData: flags.has('--remove-data'), signIns: {} });
      console.log(`\nIf Antigravity still lists ${PRODUCT}, restart it; the entry disappears once the folder is gone.`);
      return 0;
    }
    case 'rollback': {
      const to = await rollback({ loc });
      if (!to) {
        console.log('There is no previous version to go back to. Use "install --restore" to reinstall the latest backup.');
        return 1;
      }
      return 0;
    }
    case 'doctor': {
      const report = await doctor(loc);
      if (flags.has('--json')) {
        console.log(JSON.stringify(report, null, 2));
        return report.problems.length ? 1 : 0;
      }
      const i = report.installed;
      console.log(`${PRODUCT} doctor (installer ${VERSION})`);
      console.log(`  System        ${report.platform.label} — support: ${report.platform.support}`);
      console.log(`  Runtime       Node.js ${report.node}${report.runtime === 'antigravity' ? " (Antigravity's runtime)" : ''}`);
      console.log(`  Plugins       ${tilde(report.paths.plugins)}${report.antigravityProfile ? '' : '  (not found)'}`);
      console.log(`  Installed     ${i ? `${i.version ?? '?'} (running slot: ${i.slot ?? '?'}; slots: ${i.slots.join(', ') || 'none'}${i.pointer ? `; state: ${i.pointer.state}` : ''})` : 'no'}`);
      console.log(`  Service       ${report.service.host ? (report.service.status ?? 'not listed') : 'Antigravity not running'}`);
      console.log(`  Backups       ${report.backups.length} in ${tilde(report.paths.backups)}`);
      if (report.problems.length) {
        console.log('\nProblems:');
        for (const p of report.problems) console.log(`  • ${p}`);
        return 1;
      }
      console.log('\nNo problems found.');
      return 0;
    }
    case 'version':
      console.log(VERSION);
      return 0;
    default:
      console.log(`${PRODUCT} installer ${VERSION}\nCommands: install [--restore] [--source <dir>] · uninstall [--remove-data] · rollback · doctor [--json] · version`);
      return command === 'help' ? 0 : 1;
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: Error) => {
    console.error(`\n✖ ${error.message}`);
    process.exitCode = 1;
  },
);
