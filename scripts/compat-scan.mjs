// pnpm compat:scan — checks the Antigravity on this computer against ZeroG's
// host contract. The work is in src/host/scan-cli.ts (options are listed there);
// this bundles it with esbuild and runs it, so no build is needed first.
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';
import { root } from './lib.mjs';

const out = join(tmpdir(), `zerog-compat-scan-${process.pid}.mjs`);
await esbuild.build({
  entryPoints: [join(root, 'src', 'host', 'scan-cli.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: out,
  logLevel: 'warning',
  // Bundled CommonJS dependencies may call require().
  banner: { js: "import { createRequire as __zgRequire } from 'node:module'; const require = __zgRequire(import.meta.url);" },
});
try {
  const { main } = await import(pathToFileURL(out).href);
  process.exitCode = await main(process.argv.slice(2), root);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 2;
} finally {
  await rm(out, { force: true });
}
