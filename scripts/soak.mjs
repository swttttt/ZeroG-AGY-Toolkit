// Long soak of the in-window components: 5000 update cycles (or the number given).
//   pnpm bench:soak [-- 20000]
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { root } from './lib.mjs';

const cycles = process.argv[2] ?? '5000';
const vitest = join(root, 'node_modules', 'vitest', 'vitest.mjs');
const child = spawn(process.execPath, [vitest, 'run', 'tests/runtime-soak.test.ts', '--reporter=verbose'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, ZEROG_SOAK_CYCLES: cycles },
});
child.on('exit', (code) => process.exit(code ?? 1));
