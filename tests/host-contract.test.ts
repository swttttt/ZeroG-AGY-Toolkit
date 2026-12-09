import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Window } from 'happy-dom';
import { describe, expect, it } from 'vitest';
import { HOST_CREDENTIALS, HOST_ENUM_VALUES, HOST_ENUMS, HOST_PATHS, HOST_REQUEST_VALUES, HOST_RPC, HOST_TEXT_GUARDS, type HostEnumKind } from '../src/host/contract';
import { HostEnums } from '../src/host/enums';
import { transcriptPath } from '../src/host/paths';
import { defaultVaultTargets } from '../src/server/account-vault';
import { HOST_ANCHORS, HOST_THEME_VARS } from '../src/shared/host-anchors';

/*
 * Every place ZeroG leans on Antigravity must be listed in the host contract
 * (src/host/contract.ts, src/shared/host-anchors.ts): that list is what the
 * compatibility check watches and what `pnpm compat:scan` looks for in a new
 * Antigravity. These tests fail when code starts using something new without
 * listing it, or when the list keeps something the code no longer uses.
 */

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(join(root, dir), { withFileTypes: true })) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) out.push(...sources(p));
    else if (/\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

/** `="agent-input-box"`, `^="overview-panel-row-"`, `*="diff"`: one per data-testid match in the text. */
const testIds = (text: string) => new Set([...text.matchAll(/data-testid([\^*]?)=\\?["']([^"'\\]+)/g)].map((m) => `${m[1]}=${m[2]}`));
/** Antigravity's own class names (agy-…), not custom properties (--agy-…) or attributes (data-agy-…). */
const agyClasses = (text: string) => new Set([...text.matchAll(/(?<![\w-])\.?(agy-[a-z][a-z0-9-]*)/g)].map((m) => m[1]!));
const agyAttrs = (text: string) => new Set([...text.matchAll(/(?<![\w-])data-agy-[a-z][a-z0-9-]*/g)].map((m) => m[0]));
/** Theme variables read without a fallback: var(--x) but not var(--x, …). */
const themeReads = (text: string) => new Set([...text.matchAll(/var\((--[a-z0-9-]+)\)/g)].map((m) => m[1]!).filter((v) => !v.startsWith('--zg-')));

const anchorText = HOST_ANCHORS.map((a) => a.selector).join('\n');
const guardText = HOST_TEXT_GUARDS.join('\n');
/** The in-window components: enhance-runtime.ts and its modules in src/native/enhance/. */
const enhanceRuntime = ['src/native/enhance-runtime.ts', ...sources('src/native/enhance')].map(read).join('\n');
const translateRuntime = read('src/native/runtime.ts');

describe('parts of Antigravity’s window', () => {
  it('every data-testid the in-window components use is an anchor', () => {
    const listed = testIds(anchorText);
    const missing = [...testIds(enhanceRuntime)].filter((id) => !listed.has(id));
    expect(missing, 'add these to HOST_ANCHORS in src/shared/host-anchors.ts').toEqual([]);
  });

  it('every agy- class and data-agy- attribute they use is an anchor', () => {
    const classes = agyClasses(anchorText);
    const attrs = agyAttrs(anchorText);
    expect([...agyClasses(enhanceRuntime)].filter((c) => !classes.has(c))).toEqual([]);
    expect([...agyAttrs(enhanceRuntime)].filter((a) => !attrs.has(a))).toEqual([]);
  });

  it('every theme variable they read without a fallback is checked, and only those', () => {
    expect([...themeReads(enhanceRuntime)].sort()).toEqual([...HOST_THEME_VARS].sort());
  });

  it('the translation keeps its hands off every listed content area, and nothing else is unlisted', () => {
    for (const guard of HOST_TEXT_GUARDS) expect(translateRuntime, guard).toContain(`'${guard}'`);
    const listed = new Set([...testIds(guardText), ...testIds(anchorText)]);
    expect([...testIds(translateRuntime)].filter((id) => !listed.has(id))).toEqual([]);
  });

  it('every selector is one a browser accepts, and ids are unique', () => {
    const { document } = new Window();
    for (const s of [...HOST_ANCHORS.map((a) => a.selector), ...HOST_TEXT_GUARDS]) expect(() => document.querySelector(s), s).not.toThrow();
    expect(new Set(HOST_ANCHORS.map((a) => a.id)).size).toBe(HOST_ANCHORS.length);
  });
});

describe('the language server', () => {
  const code = sources('src')
    .filter((f) => f !== 'src/host/contract.ts')
    .map((f) => [f, read(f)] as const);

  it('is only addressed through the contract', () => {
    const direct = code.filter(([, t]) => t.includes('LanguageServerService')).map(([f]) => f);
    expect(direct, 'build the URL with hostRpcUrl()').toEqual([]);
  });

  it('lists no method the code no longer calls', () => {
    const all = code.map(([, t]) => t).join('\n');
    const unused = HOST_RPC.filter((m) => !all.includes(`'${m.method}'`)).map((m) => m.method);
    expect(unused).toEqual([]);
  });

  it('enum prefixes are only stripped through the contract', () => {
    const prefixes = code.flatMap(([f, t]) => [...t.matchAll(/\/\^([A-Z][A-Z0-9]*_(?:[A-Z0-9]+_)*)\//g)].map((m) => `${f}: ${m[1]}`));
    expect(prefixes, 'use hostEnums.note() or enumValue() with a HOST_ENUMS family').toEqual([]);
  });

  it('every prefixed value the code names is listed, and so is every request value', () => {
    const families = Object.entries(HOST_ENUMS) as [HostEnumKind, string][];
    const named: string[] = [];
    for (const [, text] of code) {
      for (const m of text.matchAll(/['"`]([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)['"`]/g)) {
        const literal = m[1]!;
        const family = families.find(([, p]) => literal.startsWith(p) && literal.length > p.length);
        if (family) named.push(`${family[0]}:${literal.slice(family[1].length)}`);
      }
    }
    const listed = new Set(families.flatMap(([k]) => (HOST_ENUM_VALUES[k] ?? []).map((v) => `${k}:${v}`)));
    expect([...new Set(named)].filter((n) => !listed.has(n))).toEqual([]);
    const all = code.map(([, t]) => t).join('\n');
    for (const v of HOST_REQUEST_VALUES) expect(all, v).toContain(`'${v}'`);
  });
});

describe('files and the sign-in', () => {
  it('match what the code reads', () => {
    const transcript = HOST_PATHS.find((p) => p.id === 'transcript')!;
    const id = '11111111-2222-4333-8444-555555555555';
    expect(transcriptPath('/app', id).replace(/\\/g, '/')).toBe(`/app/${transcript.path.replace('<conversation>', id)}`);
    expect(defaultVaultTargets({ APPDATA: 'C:\\Roaming' }).active).toBe(HOST_CREDENTIALS.windows);
    expect(defaultVaultTargets({ APPDATA: 'C:\\Roaming' }).scopeFile.replace(/\\/g, '/')).toMatch(new RegExp(`/Antigravity/${HOST_PATHS.find((p) => p.id === 'scope')!.path}$`));
  });
});

describe('enum values met at run time', () => {
  it('are stripped of their family prefix and recorded once, newest first out', () => {
    const e = new HostEnums();
    expect(e.note('stepStatus', 'CORTEX_STEP_STATUS_DONE')).toBe('DONE');
    expect(e.note('stepStatus', 'CORTEX_STEP_STATUS_DONE')).toBe('DONE');
    expect(e.note('runStatus', 'CASCADE_RUN_STATUS_RUNNING')).toBe('RUNNING');
    expect(e.note('stepStatus', undefined)).toBe('');
    expect(e.take()).toEqual({ stepStatus: ['DONE'], runStatus: ['RUNNING'] });
    expect(e.take()).toEqual({});
    e.note('stepStatus', 'CORTEX_STEP_STATUS_NEW_THING');
    expect(e.take()).toEqual({ stepStatus: ['NEW_THING'] });
  });

  it('keep only enum names, never free text', () => {
    const e = new HostEnums();
    expect(e.note('stepType', 'some user text')).toBe('some user text');
    e.note('stepType', `CORTEX_STEP_TYPE_${'X'.repeat(80)}`);
    expect(e.take()).toEqual({});
  });
});
