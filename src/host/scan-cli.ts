import { existsSync, openSync, readSync, closeSync, readdirSync } from 'node:fs';
import { mkdir, open, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { isHubPage, listTargets, portFileCandidates, probeEndpoint, readDevtoolsPort } from '../native/devtools.js';
import { builtInTranslation } from '../native/i18n/index.js';
import { statusLines } from '../native/i18n/sync-cli.js';
import { findAntigravityExe } from '../native/launch.js';
import { hostVersionOf } from '../shared/host-anchors.js';
import { appVersionOf, HOST_APP_PAGE } from './contract.js';
import { discoverLanguageServer } from './discovery.js';
import { resolvePaths } from './paths.js';
import { recordFixtures } from './record.js';
import { baselineText, BinaryScanner, catalogMessages, compareScan, dictionaryMissing, englishCatalogPath, pickBaseline, scanUi, SCAN_KIND, toBaseline, windowAssets, windowStrings, type ScanBaseline, type ScanParts } from './scan.js';

/*
 * pnpm compat:scan [options]
 *
 * Checks the Antigravity on this computer against ZeroG's host contract
 * (src/host/contract.ts, src/shared/host-anchors.ts) and compares it with the
 * baseline of an earlier version in tests/fixtures/agy/. Read-only: it fetches
 * the window's code from the running language server and reads the language
 * server's binary. When available it checks the live window list without
 * attaching to any page or saving any of its URLs.
 *
 *   --install <dir>   Antigravity's install folder (found automatically otherwise)
 *   --url <url>       the language server's address, e.g. http://127.0.0.1:5246
 *   --against <ver>   compare with this baseline instead of the newest earlier one
 *   --save            write tests/fixtures/agy/<version>/scan.json, and record
 *                     redacted host answers there for the fixture tests
 *   --json            print the report as JSON
 *
 * Exit code 1 when something ZeroG uses was not found, 2 when nothing could be read.
 */

interface Options {
  install?: string;
  url?: string;
  against?: string;
  save: boolean;
  json: boolean;
}

function parseArgs(argv: string[]): Options {
  const o: Options = { save: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const value = () => {
      const v = argv[++i];
      if (!v) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === '--install') o.install = value();
    else if (a === '--url') o.url = value().replace(/\/+$/, '');
    else if (a === '--against') o.against = value();
    else if (a === '--save') o.save = true;
    else if (a === '--json') o.json = true;
    else throw new Error(`unknown option ${a}`);
  }
  return o;
}

async function fetchText(url: string, timeoutMs = 30_000): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

/** The window's page and the scripts and styles it loads, from the language server. */
async function readWindowCode(base: string) {
  const html = await fetchText(`${base}${HOST_APP_PAGE}`, 5000);
  const assets = windowAssets(html);
  const parts = await Promise.all(assets.map(({ path }) => fetchText(`${base}${path}`)));
  const scripts = parts.filter((_, i) => assets[i]!.script);
  const paths = assets.map((a) => a.path);
  const catalog = paths.map((path, i) => englishCatalogPath(path, parts[i]!)).find(Boolean);
  return { version: appVersionOf(html), code: [html, ...parts].join('\n'), scripts, catalog, assets: paths };
}

/** package.json's version inside resources/app.asar, when the window is not running. */
function asarVersion(asar: string): string | null {
  const fd = openSync(asar, 'r');
  try {
    const head = Buffer.alloc(16);
    readSync(fd, head, 0, 16, 0);
    const headerSize = head.readUInt32LE(4);
    const jsonSize = head.readUInt32LE(12);
    if (jsonSize > 64 * 1024 * 1024) return null;
    const json = Buffer.alloc(jsonSize);
    readSync(fd, json, 0, jsonSize, 16);
    const entry = (JSON.parse(json.toString('utf8')) as { files?: Record<string, { size: number; offset: string }> }).files?.['package.json'];
    if (!entry) return null;
    const pkg = Buffer.alloc(entry.size);
    readSync(fd, pkg, 0, entry.size, 8 + headerSize + Number(entry.offset));
    return (JSON.parse(pkg.toString('utf8')) as { version?: string }).version ?? null;
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

/** Antigravity's resources folder: Windows and Linux next to the executable, macOS inside the app bundle. */
async function findResources(install?: string): Promise<string | null> {
  const roots: string[] = [];
  if (install) roots.push(install);
  else {
    const exe = await findAntigravityExe(process.env).catch(() => null);
    if (exe) roots.push(/\.app$/i.test(exe) ? exe : dirname(exe));
  }
  for (const r of roots) for (const p of [join(r, 'resources'), join(r, 'Contents', 'Resources'), r]) if (existsSync(join(p, 'bin')) || existsSync(join(p, 'app.asar'))) return p;
  return null;
}

function findBinary(resources: string): string | null {
  const bin = join(resources, 'bin');
  if (!existsSync(bin)) return null;
  const names = readdirSync(bin).filter((n) => /^language_server/i.test(n) && !/\.(json|txt|md)$/i.test(n));
  return names.length ? join(bin, names.sort((a, b) => a.length - b.length)[0]!) : null;
}

async function scanBinary(file: string): Promise<ReturnType<BinaryScanner['result']>> {
  const scanner = new BinaryScanner();
  const fh = await open(file, 'r');
  try {
    const buf = Buffer.alloc(16 * 1024 * 1024);
    for (;;) {
      const { bytesRead } = await fh.read(buf, 0, buf.length, null);
      if (!bytesRead) break;
      scanner.feed(buf.subarray(0, bytesRead));
    }
  } finally {
    await fh.close();
  }
  return scanner.result();
}

async function loadBaselines(dir: string): Promise<Map<string, ScanBaseline>> {
  const out = new Map<string, ScanBaseline>();
  if (!existsSync(dir)) return out;
  for (const v of readdirSync(dir)) {
    const file = join(dir, v, 'scan.json');
    if (!existsSync(file)) continue;
    try {
      const b = JSON.parse(await readFile(file, 'utf8')) as ScanBaseline;
      if (b.kind === SCAN_KIND) out.set(b.version, b);
    } catch {
      // A broken baseline is skipped; --save writes it again.
    }
  }
  return out;
}

function translatedBy(): (text: string) => boolean {
  const cfg = builtInTranslation('zh-CN');
  if (!cfg) return () => false;
  const templates = cfg.templates.map(([source, flags]) => new RegExp(source, flags));
  return (text) => {
    const t = text.replace(/\s+/g, ' ').trim();
    return t in cfg.dict || templates.some((r) => r.test(t));
  };
}

export async function main(argv: string[], root: string): Promise<number> {
  const o = parseArgs(argv);
  const say = (line = '') => {
    if (!o.json) console.log(line);
  };
  const fixtures = join(root, 'tests', 'fixtures', 'agy');

  // 1. The window's code, from the running language server.
  let base = o.url ?? null;
  // The hub file also carries the token the recorder needs for the host's calls.
  const ls = o.url ? null : discoverLanguageServer(resolvePaths(process.env).appDataDir, {});
  if (ls) base = `http://${ls.address}`;
  let window: Awaited<ReturnType<typeof readWindowCode>> | null = null;
  if (base) {
    try {
      window = await readWindowCode(base);
      say(`window code: ${window.assets.join(', ')} (${Math.round(window.code.length / 1024)} KiB) from ${base}`);
    } catch (error) {
      say(`window code: not read (${(error as Error).message})`);
    }
  } else say('window code: not read (Antigravity is not running)');

  // Keep the window checks even if the separate catalog cannot be read. Never save
  // an incomplete catalog as the baseline for the next version.
  let messages: string[] = [];
  let catalogError: string | null = null;
  if (base && window?.catalog) {
    try {
      messages = catalogMessages(await fetchText(`${base}${window.catalog}`));
      say(`English catalog: ${window.catalog} (${messages.length} messages)`);
    } catch (error) {
      catalogError = `English catalog not read (${(error as Error).message})`;
    }
  }

  // 2. The language server's binary.
  const resources = await findResources(o.install);
  const binaryFile = resources ? findBinary(resources) : null;
  const binary = binaryFile ? await scanBinary(binaryFile) : undefined;
  say(binaryFile ? `language server: ${binaryFile}` : 'language server: not found (pass --install <folder>)');

  const version = window?.version ?? (resources && existsSync(join(resources, 'app.asar')) ? asarVersion(join(resources, 'app.asar')) : null);
  if (!version || (!window && !binary)) {
    console.error('Nothing to check: start Antigravity, or pass --install <folder> or --url <address>.');
    return 2;
  }

  const dictKeys = Object.keys(builtInTranslation('zh-CN')?.dict ?? {});
  const parts: ScanParts = {
    version,
    ...(window ? { ui: { findings: scanUi(window.code, version), strings: windowStrings(window.scripts, messages), dictionaryMissing: dictionaryMissing(dictKeys, window.code, messages) } } : {}),
    ...(binary ? { binary } : {}),
    translated: translatedBy(),
  };
  const baselines = await loadBaselines(fixtures);
  const against = o.against ?? pickBaseline(version, [...baselines.keys()]);
  if (o.against && !baselines.has(o.against)) throw new Error(`no baseline for ${o.against} in ${fixtures}`);
  const report = compareScan(parts, against ? baselines.get(against)! : null);
  if (catalogError) {
    report.problems.push(catalogError);
    report.dictionaryGone = [];
    report.newText = [];
  }

  // The window bundle can pass every static check even when the bridge skips
  // the real window. Only compare against the local instance we discovered.
  const port = ls && window ? await readDevtoolsPort(portFileCandidates()) : null;
  const probe = await probeEndpoint(port);
  if (ls && port && probe.state === 'ok' && hostVersionOf(probe.browser) === version) {
    const targets = await listTargets(port).catch(() => null);
    if (!targets) report.problems.push('could not read the Antigravity window list');
    else if (!targets.some((target) => isHubPage(target, port, ls.address))) report.problems.push('no Antigravity window matches the native bridge');
    else say('native bridge: found a matching Antigravity window');
  } else {
    report.skipped.push('live window matching (requires the local Antigravity instance with enhanced mode active)');
  }

  if (o.json) console.log(JSON.stringify(report, null, 2));
  else {
    say();
    say(`Antigravity ${version}${report.against ? `, compared with ${report.against}` : ', no earlier baseline'}`);
    say(report.problems.length ? `\n✗ ${report.problems.length} thing(s) ZeroG uses were not found:` : '\n✓ all completed compatibility checks passed');
    for (const p of report.problems) say(`  - ${p}`);
    const list = (title: string, rec: Partial<Record<string, string[]>>) => {
      const entries = Object.entries(rec).filter(([, v]) => v?.length);
      if (!entries.length) return;
      say(`\n${title}:`);
      for (const [k, v] of entries) say(`  ${k}: ${v!.join(', ')}`);
    };
    list('enum values added (check the mappings in src/agents/steps.ts, src/host/adapter.ts)', report.enumsAdded);
    list('enum values removed', report.enumsRemoved);
    if (report.dictionaryGone.length) {
      say(`\ntranslation entries whose English text is gone (${report.dictionaryGone.length}; probably reworded):`);
      for (const k of report.dictionaryGone.slice(0, 80)) say(`  ${JSON.stringify(k)}`);
    }
    if (report.newText.length) {
      say(`\nnew interface text the translation does not cover (${report.newText.length}; candidates for src/native/i18n):`);
      for (const k of report.newText.slice(0, 200)) say(`  ${JSON.stringify(k)}`);
      if (report.newText.length > 200) say(`  … and ${report.newText.length - 200} more (--json lists all)`);
    }
    // Text added to the Chinese tables has to reach every other language too.
    const tables = statusLines();
    say(`\nbuilt-in translations${tables.ok ? ': every language has every text in the Chinese tables' : ' (after adding new text to the Chinese tables: pnpm i18n:native todo, translate, merge)'}:`);
    for (const line of tables.lines) say(`  ${line}`);
    if (report.skipped.length) say(`\nnot checked: ${report.skipped.join(', ')}`);
  }

  if (o.save && !catalogError) {
    const dir = join(fixtures, version);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'scan.json'), baselineText(toBaseline(parts)));
    say(`\nsaved ${join('tests', 'fixtures', 'agy', version, 'scan.json')}`);
    if (ls) {
      const files = await recordFixtures(ls, dir, resolvePaths(process.env).appDataDir);
      say(`recorded ${files.length} redacted host answer(s): ${files.map((f) => basename(f)).join(', ')} — review them before committing`);
    } else say('host answers not recorded: that needs the running Antigravity found through its hub file (no --url)');
  }
  return report.problems.length ? 1 : 0;
}
