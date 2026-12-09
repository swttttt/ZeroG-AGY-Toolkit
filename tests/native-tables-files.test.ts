// The built server keeps the Antigravity translation tables besides Chinese out of server.mjs:
// each is native-i18n/<lang>.json next to it, read the first time its language is used
// (scripts/lib.mjs, nativeTablesAsFiles). Built here the same way, then compared with the source.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NATIVE_TABLES_DIR, nativeTablesAsFiles, root } from '../scripts/lib.mjs';
import { builtInTranslation, hasBuiltInTranslation } from '../src/native/i18n';
import { NATIVE_TABLES } from '../src/native/i18n/tables';

type I18n = typeof import('../src/native/i18n');

let dir = '';
let code = '';
let built: I18n;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'zerog-native-tables-'));
  const outfile = join(dir, 'server.mjs');
  await esbuild.build({
    entryPoints: [join(root, 'src', 'native', 'i18n', 'index.ts')],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    logLevel: 'silent',
    plugins: [nativeTablesAsFiles()],
  });
  code = readFileSync(outfile, 'utf8');
  built = (await import(pathToFileURL(outfile).href)) as I18n;
}, 60_000);

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('Antigravity translation tables as files in the build', () => {
  const langs = Object.keys(NATIVE_TABLES) as (keyof typeof NATIVE_TABLES)[];

  it('writes one file per language and keeps the tables out of the bundle', () => {
    expect(langs.length).toBeGreaterThan(0);
    for (const lang of langs) expect(existsSync(join(dir, NATIVE_TABLES_DIR, `${lang}.json`)), lang).toBe(true);
    // A Japanese text only the ja table has (the Chinese tables stay in the bundle).
    const ja = NATIVE_TABLES.ja!();
    const sample = Object.values(ja.dict).find((v) => /[ぁ-ヿ]/.test(v))!;
    expect(code).not.toContain(sample);
    expect(code).not.toContain(JSON.stringify(sample).slice(1, -1));
  });

  it('gives every language the same translation as the source tables', () => {
    for (const lang of langs) expect(built.builtInTranslation(lang), lang).toEqual(builtInTranslation(lang));
    expect(built.builtInTranslation('zh-CN')).toEqual(builtInTranslation('zh-CN'));
    expect(built.builtInTranslation('zh-TW')).toEqual(builtInTranslation('zh-TW'));
  });

  it('knows which languages have tables without reading them', () => {
    for (const lang of [...langs, 'zh-CN', 'zh-TW', 'en', 'pl'] as const) expect(built.hasBuiltInTranslation(lang), lang).toBe(hasBuiltInTranslation(lang));
  });

  it('turns a missing file into "no built-in translation", reported once', async () => {
    const lang = langs.find((l) => l !== 'ja')!;
    rmSync(join(dir, NATIVE_TABLES_DIR, `${lang}.json`));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      // A fresh module instance: the one above has this language cached already.
      const fresh = (await import(`${pathToFileURL(join(dir, 'server.mjs')).href}?missing`)) as I18n;
      expect(fresh.builtInTranslation(lang)).toBeNull();
      expect(fresh.builtInTranslation(lang)).toBeNull();
      expect(error).toHaveBeenCalledTimes(1);
      expect(String(error.mock.calls[0]![0])).toContain(lang);
      expect(fresh.hasBuiltInTranslation(lang)).toBe(true);
    } finally {
      error.mockRestore();
    }
  });
});
