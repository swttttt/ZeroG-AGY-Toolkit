// Repository checks (run by `pnpm lint` and CI):
//
//   - text files hold no stray control characters (a backspace in a regex, a NUL)
//   - shell scripts have a shebang (unless sourced) and no CRLF line endings
//   - JSON files parse
//   - nothing that looks like a private key or an access token is committed
//   - tests hold no `.only(`
//   - relative links in Markdown point at files that exist
//   - every README lists every language in the same order
//   - with --release: the package version has a CHANGELOG entry
//   - then the code rules in biome.json (Biome)
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const release = process.argv.includes('--release');
/** @type {string[]} */
const problems = [];
/**
 * @param {string} file
 * @param {string} msg
 */
const fail = (file, msg) => problems.push(`${file}: ${msg}`);

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root })
  .toString()
  .split('\0')
  .filter(Boolean)
  .filter((f) => existsSync(join(root, f)) && statSync(join(root, f)).isFile());

const TEXT = new Set(['.ts', '.tsx', '.mts', '.mjs', '.js', '.json', '.md', '.css', '.html', '.yml', '.yaml', '.sh', '.ps1', '.txt', '.svg', '']);
const BINARY_NAMES = new Set(['LICENSE']);
/** @type {[RegExp, string][]} */
const SECRET_PATTERNS = [
  [/-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/, 'a private key'],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}\b/, 'a GitHub token'],
  [/\bgithub_pat_[A-Za-z0-9_]{40,}\b/, 'a GitHub token'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'an AWS access key'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, 'a Google API key'],
  [/\bsk-ant-[A-Za-z0-9_-]{20,}\b/, 'an Anthropic API key'],
];

for (const file of files) {
  const ext = extname(file).toLowerCase();
  if (!TEXT.has(ext) && !BINARY_NAMES.has(file)) continue;
  if (ext === '' && !BINARY_NAMES.has(file) && !file.startsWith('.')) continue;
  const text = readFileSync(join(root, file), 'utf8');

  // eslint-disable-next-line no-control-regex
  const ctrl = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.exec(text);
  if (ctrl) {
    const line = text.slice(0, ctrl.index).split('\n').length;
    fail(file, `control character U+${ctrl[0].charCodeAt(0).toString(16).padStart(4, '0')} on line ${line}`);
  }
  for (const [re, what] of SECRET_PATTERNS) if (re.test(text)) fail(file, `looks like it contains ${what}`);

  if (ext === '.sh') {
    if (text.includes('\r\n')) fail(file, 'CRLF line endings (macOS and Linux need LF)');
    const sourced = /^# Sourced by /m.test(text.split('\n')[0] ?? '');
    if (!sourced && !text.startsWith('#!')) fail(file, 'no shebang');
  }
  if (ext === '.json' && !file.startsWith('tsconfig')) {
    try {
      JSON.parse(text);
    } catch (error) {
      fail(file, `invalid JSON: ${/** @type {Error} */ (error).message}`);
    }
  }
  if (file.startsWith('tests/') && /\b(?:it|describe|test)\.only\(/.test(text)) fail(file, 'a focused test (.only) would skip the others');

  if (ext === '.md') {
    for (const m of text.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const target = /** @type {string} */ (m[1]);
      if (/^(?:[a-z]+:|#|mailto:)/i.test(target)) continue;
      const path = normalize(join(root, dirname(file), decodeURI(/** @type {string} */ (target.split('#')[0]))));
      if (!existsSync(path)) fail(file, `broken link: ${target}`);
    }
  }
}

// Every README offers every language, in the same order.
const LANGUAGES = ['README.md', 'README.en.md', 'README.zh-TW.md', 'README.fr.md', 'README.ja.md', 'README.ko.md', 'README.de.md', 'README.es.md', 'README.ru.md', 'README.vi.md', 'README.pt-BR.md', 'README.tr.md', 'README.th.md'];
const readmes = files.filter((f) => /^README(\.[\w-]+)?\.md$/.test(f));
if (readmes.length > 1) {
  for (const f of readmes) {
    const at = LANGUAGES.indexOf(f);
    if (at < 0) {
      fail(f, 'README language is not in the navigation list');
      continue;
    }
    // The first line lists every language in a fixed order; the README's own language is bold and has no link.
    const items = /** @type {string} */ (readFileSync(join(root, f), 'utf8').split('\n')[0]).split(' | ');
    const bad = items.length !== LANGUAGES.length || items.some((item, i) => (i === at ? !/^\*\*[^*[\]]+\*\*$/.test(item) : !item.endsWith(`](${LANGUAGES[i]})`)));
    if (bad) fail(f, 'first line must be the language navigation, in the fixed order, with its own language in bold');
  }
  if (release) for (const f of LANGUAGES) if (!readmes.includes(f)) fail(f, 'README translation is missing');
}

if (release) {
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
  if (!new RegExp(`^## \\[${version.replace(/\./g, '\\.')}\\]`, 'm').test(changelog)) fail('CHANGELOG.md', `no entry for ${version}`);
}

if (problems.length) {
  console.error(`lint: ${problems.length} problem(s)\n${problems.map((p) => `  ${p}`).join('\n')}`);
  process.exit(1);
}
console.log(`lint: ${files.length} files checked, no problems`);

// Code rules (biome.json): React hook dependencies, unhandled promises, unused code, import cycles…
const biome = join(root, 'node_modules', '@biomejs', 'biome', 'bin', 'biome');
try {
  execFileSync(process.execPath, [biome, 'lint', '--max-diagnostics=200'], { cwd: root, stdio: 'inherit' });
} catch {
  console.error('lint: code rules failed (see above; biome.json lists them)');
  process.exit(1);
}
