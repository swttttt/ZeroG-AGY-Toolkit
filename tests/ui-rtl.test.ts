// Right-to-left layout. Arabic sets dir="rtl" on <html> and the panel mirrors through CSS logical
// properties (margin-inline-start, inset-inline-end, text-align: start, …), which equal their
// physical twins in left-to-right languages. A physical left/right declaration in ui/src/styles
// would stay put in RTL, so this test fails on one unless the line, or the comment directly above
// it, says "physical:" and why (a chart axis that runs left to right in every language, say).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..');
const stylesDir = join(root, 'ui', 'src', 'styles');
const MARKER = 'physical:';

/** Declarations tied to the left or the right edge. */
const PHYSICAL = [
  /(?:^|[\s;{])(?:margin|padding)-(?:left|right)\s*:/,
  /(?:^|[\s;{])border-(?:left|right)(?:-[a-z]+)?\s*:/,
  /(?:^|[\s;{])border-(?:top|bottom)-(?:left|right)-radius\s*:/,
  /(?:^|[\s;{])(?:left|right)\s*:/,
  /(?:^|[\s;{])text-align\s*:\s*(?:left|right)\b/,
  /(?:^|[\s;{])(?:float|clear)\s*:\s*(?:left|right)\b/,
];

/** Each line split into its code and its comment text, following comments across lines. */
function splitLines(css: string): { code: string; comment: string }[] {
  const out: { code: string; comment: string }[] = [];
  let inComment = false;
  for (const line of css.split(/\r?\n/)) {
    let code = '';
    let comment = '';
    let i = 0;
    while (i < line.length) {
      const next = line.indexOf(inComment ? '*/' : '/*', i);
      const piece = next < 0 ? line.slice(i) : line.slice(i, next);
      if (inComment) comment += piece;
      else code += piece;
      if (next < 0) break;
      i = next + 2;
      inComment = !inComment;
    }
    out.push({ code, comment });
  }
  return out;
}

/** Physical declarations without the marker: "line: code" for each. */
function violations(css: string): string[] {
  const found: string[] = [];
  let above = '';
  splitLines(css).forEach(({ code, comment }, i) => {
    if (code.trim() === '') {
      // A comment-only line belongs to the code below it; a blank line ends that.
      above = comment ? `${above} ${comment}` : '';
      return;
    }
    if (PHYSICAL.some((re) => re.test(code)) && !`${above} ${comment}`.includes(MARKER)) found.push(`${i + 1}: ${code.trim()}`);
    above = '';
  });
  return found;
}

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return cssFiles(path);
    return name.endsWith('.css') ? [path] : [];
  });
}

/** Lucide icons that point along the reading direction, by component name → svg class. */
const DIRECTIONAL_ICONS: Record<string, string> = {
  ArrowLeft: 'lucide-arrow-left',
  ArrowRight: 'lucide-arrow-right',
  ArrowUpRight: 'lucide-arrow-up-right',
  ChevronLeft: 'lucide-chevron-left',
  ChevronRight: 'lucide-chevron-right',
  ChevronsLeft: 'lucide-chevrons-left',
  ChevronsRight: 'lucide-chevrons-right',
  CornerDownLeft: 'lucide-corner-down-left',
  ExternalLink: 'lucide-external-link',
  LogIn: 'lucide-log-in',
  LogOut: 'lucide-log-out',
  PanelLeft: 'lucide-panel-left',
  PanelLeftClose: 'lucide-panel-left-close',
  PanelLeftOpen: 'lucide-panel-left-open',
  Redo2: 'lucide-redo-2',
  Reply: 'lucide-reply',
  Send: 'lucide-send',
  Undo2: 'lucide-undo-2',
};

/** Every lucide-react component the panel imports. */
function importedIcons(dir: string): Set<string> {
  const names = new Set<string>();
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const path = join(d, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.tsx?$/.test(name)) {
        for (const [, list] of readFileSync(path, 'utf8').matchAll(/import\s*\{([^}]*)\}\s*from\s*'lucide-react'/g))
          for (const part of list?.split(',') ?? []) {
            const icon = part.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]?.trim();
            if (icon) names.add(icon);
          }
      }
    }
  };
  walk(dir);
  return names;
}

describe('right-to-left styles', () => {
  it('the check catches physical properties and honours the marker', () => {
    expect(violations('a { margin-left: 4px; }')).toHaveLength(1);
    expect(violations('a {\n  padding-right: 2px;\n  border-left: 1px solid;\n  right: 0;\n  text-align: left;\n}')).toHaveLength(4);
    expect(violations('a { margin-inline-start: 4px; inset-inline-end: 0; text-align: end; border-inline-start: 0; }')).toEqual([]);
    expect(violations('a {\n  /* physical: a chart axis */\n  left: 0;\n}')).toEqual([]);
    expect(violations('a {\n  /* physical: a chart axis,\n     on two lines */\n  left: 0;\n}')).toEqual([]);
    expect(violations('a {\n  left: 0; /* physical: a chart axis */\n}')).toEqual([]);
    expect(violations('/* physical: too far away */\n\na { left: 0; }')).toHaveLength(1);
    expect(violations('/* margin-left: 4px in a comment */\n.acct-menu__left {\n  transition: left 1s;\n}')).toEqual([]);
  });

  it('uses logical properties for every left/right in ui/src/styles, or says why not', () => {
    const files = cssFiles(stylesDir);
    expect(files.length).toBeGreaterThan(10);
    const found = files.flatMap((file) => violations(readFileSync(file, 'utf8')).map((v) => `${relative(root, file).replace(/\\/g, '/')}:${v}`));
    expect(found).toEqual([]);
  });

  it('mirrors every imported icon that points along the reading direction', () => {
    const styles = cssFiles(stylesDir)
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n');
    const rtlRules = [...styles.matchAll(/\[dir='rtl'\][^{]*\{[^}]*\}/g)].map((m) => m[0]).filter((rule) => /scale:\s*-1 1/.test(rule));
    const imported = importedIcons(join(root, 'ui', 'src'));
    const missing = Object.entries(DIRECTIONAL_ICONS)
      .filter(([icon, cls]) => imported.has(icon) && !rtlRules.some((rule) => rule.includes(`.${cls}`)))
      .map(([icon]) => icon);
    expect(missing).toEqual([]);
  });
});
