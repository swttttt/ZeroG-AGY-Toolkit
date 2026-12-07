import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { startDetachedScript } from '../src/native/launch';
import { redact } from '../src/server/logger';
import { cleanName } from '../src/server/native-services';

const root = join(__dirname, '..');
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sources(full);
    return /\.(ts|tsx|mjs)$/.test(name) ? [full] : [];
  });
}
const files = [...sources(join(root, 'src')), ...sources(join(root, 'scripts'))].map((f) => ({ name: relative(root, f), text: readFileSync(f, 'utf8') }));

describe('security invariants (static)', () => {
  it('never runs a command through a shell', () => {
    for (const f of files) {
      expect(f.text, f.name).not.toMatch(/\bexecSync\s*\(|\bchild_process['"]\)\.exec\b|\bshell\s*:\s*true\b/);
      // exec(…) from child_process (not RegExp#exec) would take a whole command line.
      expect(f.text, f.name).not.toMatch(/import\s*\{[^}]*\bexec\b[^}]*\}\s*from\s*['"]node:child_process['"]/);
    }
  });

  it('passes program arguments as arrays, never as one string', () => {
    const calls = files.flatMap((f) => [...f.text.matchAll(/\b(spawn|execFile)\(\s*([^,]+),\s*(\[|\w+)/g)].map((m) => ({ file: f.name, call: m[0], next: m[3] })));
    expect(calls.length).toBeGreaterThan(5);
    // `args`: the installer's cmdkey helper, whose callers pass arrays built from fixed patterns.
    for (const c of calls) expect(['[', 'args'], `${c.file}: ${c.call}`).toContain(c.next);
  });

  it('gives PowerShell its input through an environment variable, not the script text', () => {
    const launch = files.find((f) => f.name.endsWith('launch.ts'))!.text;
    expect(launch).toMatch(/ZEROG_PS_INPUT: JSON\.stringify\(input\)/);
    expect(launch).toMatch(/-EncodedCommand/);
  });

  it('binds the server to loopback only and compares tokens in constant time', () => {
    const http = files.find((f) => f.name.endsWith('http.ts'))!.text;
    expect(http).toMatch(/server\.listen\(opts\.port, '127\.0\.0\.1'/);
    expect(http).toMatch(/timingSafeEqual/);
  });

  it('binds the proxy credential relay to loopback only', () => {
    const relay = files.find((f) => f.name.endsWith('proxy-relay.ts'))!.text;
    expect(relay).toMatch(/server\.listen\([^,()]+, '127\.0\.0\.1'/);
  });

  it('shows previewed HTML only in an iframe with an empty sandbox', () => {
    const runtime = files.find((f) => f.name.endsWith('enhance-runtime.ts'))!.text;
    expect(runtime).toMatch(/el\('iframe', \{ class: 'zg-preview__frame', sandbox: ''/);
  });

  it('starts external subagents and dropped folders without ZeroG environment', () => {
    const agent = files.find((f) => f.name.endsWith('external-agent.ts'))!.text;
    expect(agent).toMatch(/const env = cleanEnv\(/);
    const services = files.find((f) => f.name.endsWith('native-services.ts'))!.text;
    expect(services.match(/env: cleanEnv\(process\.env\)/g)?.length).toBeGreaterThanOrEqual(2);
  });
});

describe('log redaction of AI provider keys', () => {
  it('masks Google-style keys and auth header values', () => {
    // A stand-in, shorter than a real key so the repository's secret scan stays quiet.
    const key = `AIza${'FAKE0123456789abcdefghij'}`;
    expect(redact(`calling with ${key}`)).not.toContain(key);
    expect(redact('x-goog-api-key: not-a-real-key')).toBe('x-goog-api-key: ***');
    expect(redact('x-api-key=not-a-real-key')).toBe('x-api-key=***');
    expect(redact('Authorization: Bearer not-a-real-token')).toBe('Authorization: Bearer ***');
  });
});

describe('file names from conversation titles', () => {
  it.each([
    ['../../evil.md', '_.._evil.md'],
    ['..\\..\\evil.md', '_.._evil.md'],
    ['...md', 'md'],
    ['  .hidden.md', 'hidden.md'],
    ['CON.md', '_CON.md'],
    ['nul', '_nul'],
    ['Report: v2/final?.md', 'Report_ v2_final_.md'],
    ['', 'zerog-export'],
  ])('%j → %j', (input, out) => {
    expect(cleanName(input)).toBe(out);
  });

  it('caps the length', () => {
    expect(cleanName(`${'a'.repeat(400)}.md`).length).toBe(180);
  });
});

describe('detached helper scripts', () => {
  it.each(['C:\\dir\\', 'a"b', 'line\nbreak'])('refuses an argument that could break out of its quotes: %j', async (value) => {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-detached-'));
    await expect(startDetachedScript(dir, 'x', 'exit 0', { Path: value })).rejects.toThrow(/quote, a line break or a trailing backslash/);
  });
});
