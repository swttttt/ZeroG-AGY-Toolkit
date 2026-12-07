// pnpm i18n:native — keeps the built-in translations of Antigravity's interface complete
// in every language. The work is in src/native/i18n/sync-cli.ts (commands are listed there);
// this bundles it with esbuild and runs it, so no build is needed first.
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';
import { root } from './lib.mjs';

const out = join(tmpdir(), `zerog-native-i18n-${process.pid}.mjs`);
await esbuild.build({
  entryPoints: [join(root, 'src', 'native', 'i18n', 'sync-cli.ts')],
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
