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

describe('log redaction of the sign-in tokens and passwords ZeroG handles', () => {
  // Stand-ins put together at run time, so no secret scan takes the source for a real token.
  const access = ['ya29', 'a0AfB_FAKEc1d2E3f4G5h6I7j8K9l0'].join('.');
  const refresh = ['1', '', '0gFAKELm9nOpQrStUvWxYz0123456789'].join('/');
  const secret = ['GOCSPX', 'FAKEabcDEF123_xyz'].join('-');

  it('masks Google OAuth access and refresh tokens and client secrets wherever they appear', () => {
    expect(redact(`refreshed: ${access} (3599 s)`)).toBe('refreshed: ya29.*** (3599 s)');
    expect(redact(`stored ${refresh}`)).toBe('stored 1//***');
    expect(redact(`client ${secret}`)).toBe('client GOCSPX-***');
  });

  it('masks OAuth fields in JSON, in JSON kept as a string, and in a form body', () => {
    const json = JSON.stringify({ access_token: access, expires_in: 3599, refresh_token: refresh, id_token: 'eyJhbGciOi.eyJzdWIi.c2ln', client_secret: secret, token_type: 'Bearer' });
    expect(redact(json)).toBe('{"access_token":"***","expires_in":3599,"refresh_token":"***","id_token":"***","client_secret":"***","token_type":"Bearer"}');
    expect(redact(`{ "access_token": "opaque-value-1234" }`)).toBe('{ "access_token": "***" }');
    expect(redact(JSON.stringify({ body: JSON.stringify({ refresh_token: 'opaque-value-1234' }) }))).toBe('{"body":"{\\"refresh_token\\":\\"***\\"}"}');
    expect(redact(`grant_type=refresh_token&refresh_token=${refresh}&client_secret=plain-secret&client_id=123.apps.googleusercontent.com`)).toBe(
      'grant_type=refresh_token&refresh_token=***&client_secret=***&client_id=123.apps.googleusercontent.com',
    );
  });

  it('masks a bearer token without the header name before it', () => {
    expect(redact('retrying with Bearer abcdefghijklmnop.qrst-uvw_xyz== now')).toBe('retrying with Bearer *** now');
    expect(redact(`sent bearer ${access}`)).toBe('sent bearer ya29.***');
    // The word in an error message is not a token.
    expect(redact('HTTP 401: Invalid bearer token provided')).toBe('HTTP 401: Invalid bearer token provided');
    expect(redact('Bearer authentication is required')).toBe('Bearer authentication is required');
  });

  it('masks the user name and password of a URL, whatever the password holds', () => {
    expect(redact('proxy http://alice:s3cret@proxy.example.com:8080 ok')).toBe('proxy http://***@proxy.example.com:8080 ok');
    expect(redact('proxy http://alice:p@ss!w0rd#?@10.0.0.1:3128 failed')).toBe('proxy http://***@10.0.0.1:3128 failed');
    expect(redact('socks5h://bob:s:e;c=r$t%40@[::1]:1080')).toBe('socks5h://***@[::1]:1080');
    expect(redact('TypeError: Invalid URL: http://carol:pa/ss?x@proxy.example:8080')).toBe('TypeError: Invalid URL: http://***@proxy.example:8080');
    expect(redact('https://user:tok@registry.example.com/@scope/pkg')).toBe('https://***@registry.example.com/@scope/pkg');
    expect(redact('remote https://FAKEtokenvalue123@github.com/o/r.git')).toBe('remote https://***@github.com/o/r.git');
  });

  it('leaves ordinary log lines alone: paths, versions, models, times and plain URLs', () => {
    for (const line of [
      'C:\\Users\\dev\\AppData\\Roaming\\Antigravity\\User\\globalStorage\\state.vscdb',
      '/home/u/.zerog/instances/0a1b2c3d and ~/.gemini/antigravity/brain',
      'ZeroG-AGY-Toolkit 0.6.9 (sidecar) listening on 127.0.0.1:47810; Antigravity 2.39.0; v1.2.3-beta.1',
      'models gemini-2.5-pro, claude-sonnet-4-5, gpt-5.3-codex at 2026-12-11T10:00:00.000Z (+08:00)',
      'GET https://registry.npmjs.org/@types/node, http://localhost:4873/@scope/pkg, http://[::1]:8080/@x',
      'ws://127.0.0.1:9222/devtools/browser/0a1b2c3d-1111 file:///C:/x/y.txt file://C:/Users/me@corp/x 127.0.0.1//foo',
      'session 4e5f6a7b-1111-4222-8333-944445555666 step 12 took 1500 ms',
    ]) {
      expect(redact(line)).toBe(line);
    }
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
