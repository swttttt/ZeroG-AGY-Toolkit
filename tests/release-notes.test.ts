// What's new in other languages: docs/release-notes/<version>.json holds, for each interface
// language but English, the lead of every entry of that version's CHANGELOG.md section. The
// release puts it into release.json, and Antigravity's update card shows it in the interface
// language (src/update/notes.ts).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCALES } from '../src/shared/api';
import { noteHighlights } from '../src/update/notes';
import { isNewer } from '../src/update/semver';

const root = join(__dirname, '..');
const dir = join(root, 'docs', 'release-notes');
const changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
/** The last release published without translations. */
const LAST_WITHOUT = '0.6.1';
const OTHER_LANGUAGES = LOCALES.filter((l) => l !== 'en');

/** A version's CHANGELOG.md section, as scripts/release-notes.mjs cuts it. */
function section(v: string): string | null {
  const start = changelog.search(new RegExp(`^## \\[${v.replace(/\./g, '\\.')}\\]`, 'm'));
  if (start < 0) return null;
  const rest = changelog.slice(start);
  const next = rest.slice(3).search(/^## \[/m);
  return next < 0 ? rest : rest.slice(0, next + 3);
}

const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : [];

describe('release notes in other languages', () => {
  it(`exist for every release after ${LAST_WITHOUT}`, () => {
    if (isNewer(version, LAST_WITHOUT)) expect(files, `write docs/release-notes/${version}.json (see CONTRIBUTING.md, Releases)`).toContain(`${version}.json`);
  });

  for (const file of files) {
    it(`${file}: a lead for every entry, in every language`, () => {
      const v = file.replace(/\.json$/, '');
      const body = section(v);
      expect(body, `CHANGELOG.md has no section for ${v}`).not.toBeNull();
      const entries = noteHighlights(body!, 0).total;
      const leads = JSON.parse(readFileSync(join(dir, file), 'utf8')) as Record<string, unknown>;
      expect(Object.keys(leads).sort()).toEqual([...OTHER_LANGUAGES].sort());
      for (const lang of OTHER_LANGUAGES) {
        const lines = leads[lang] as string[];
        expect(lines, `${lang}: one line per entry, in the order of CHANGELOG.md`).toHaveLength(entries);
        for (const line of lines) {
          expect(typeof line === 'string' && line.trim().length > 0, `${lang}: empty line`).toBe(true);
          // The card shows 110 characters; a longer line would be cut.
          expect(line.length, `${lang}: "${line}" is longer than the card shows`).toBeLessThanOrEqual(110);
        }
      }
    });
  }
});
