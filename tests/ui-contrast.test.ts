// Text contrast in the panel: every colour the panel draws text in reaches WCAG AA (4.5:1)
// on every background it is drawn on, in the dark and the light theme. The colours are read
// from ui/src/styles/tokens.css, so a token that drifts below the line fails here, not in use.
// The panel always paints its own canvas (base.css overrides the host's body colours), so these
// two palettes are the only ones it shows.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const stylesDir = join(__dirname, '..', 'ui', 'src', 'styles');
const THEMES = ['dark', 'light'] as const;
type Theme = (typeof THEMES)[number];

/** WCAG AA for normal-size text. */
const TEXT_MIN = 4.5;
/** WCAG AA for icons, focus borders and other marks that are not text (1.4.11). */
const MARK_MIN = 3;

/** The surfaces text sits on: page, sidebar, cards, raised and hovered rows, inputs. */
const BACKGROUNDS = ['--bg-0', '--bg-1', '--surface', '--surface-2', '--surface-3', '--surface-inset'];

/** Colours used for text. Each must reach TEXT_MIN on every background. */
const TEXT = ['--fg-1', '--fg-2', '--fg-3', '--fg-4', '--accent-text', '--ok', '--warn', '--bad', '--info', '--tier-official', '--tier-parsed', '--tier-estimated'];

/** Badges: the colour on its own translucent fill, laid over any of the backgrounds. */
const ON_SOFT: Record<string, string> = {
  '--ok': '--ok-soft',
  '--warn': '--warn-soft',
  '--bad': '--bad-soft',
  '--info': '--info-soft',
  '--accent-text': '--accent-soft',
};

/** Text on a solid fill: the primary button, at rest and on hover. */
const ON_FILL: [string, string][] = [
  ['--on-accent', '--accent'],
  ['--on-accent', '--accent-hover'],
];

/** Colour tokens the styles use in `color:`/`fill:` that are not text, and why. */
const EXEMPT: Record<string, string> = {
  '--fg-faint': 'disabled text (WCAG 1.4.3 exempts inactive controls) and decorative marks: separators, idle dots',
  '--accent': 'icons, borders and fills only; accent-coloured text uses --accent-text',
  '--series-4': 'an icon colour (the star), not text; chart series are read with their labels',
  '--foreground': "Antigravity's own colours, reproduced as they are in the effects preview (17-native-ui.css)",
  '--muted-foreground': "Antigravity's own colours, reproduced as they are in the effects preview (17-native-ui.css)",
  '--warning': "Antigravity's own colours, reproduced as they are in the effects preview (17-native-ui.css)",
};
/** Exempt tokens that still mark something (an icon, a focus border), so they keep MARK_MIN. */
const MARKS = ['--accent'];

/** Custom properties per theme. The dark block is also the :root default. */
function readThemes(): Record<Theme, Record<string, string>> {
  const css = readFileSync(join(stylesDir, 'tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Record<Theme, Record<string, string>> = { dark: {}, light: {} };
  for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const theme = selector?.match(/\[data-theme='(dark|light)'\]/)?.[1] as Theme | undefined;
    if (!theme || !body) continue;
    for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) if (name && value) out[theme][name] = value.trim();
  }
  return out;
}

type Rgba = [number, number, number, number];

function parse(value: string): Rgba {
  const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
    return [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16)).concat(1) as Rgba;
  }
  const rgb = value.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Number(rgb[4])];
  throw new Error(`tokens.css: cannot read the colour ${value}; teach this test the new format`);
}

/** A translucent colour as it shows over an opaque one. */
function over(top: Rgba, under: Rgba): Rgba {
  const a = top[3];
  return [0, 1, 2].map((i) => (top[i] as number) * a + (under[i] as number) * (1 - a)).concat(1) as Rgba;
}

function luminance(c: Rgba): number {
  const [r, g, b] = c.slice(0, 3).map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(fg: Rgba, bg: Rgba): number {
  const shown = over(fg, bg);
  const [hi, lo] = [luminance(shown), luminance(bg)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const themes = readThemes();

function color(theme: Theme, token: string): Rgba {
  const value = themes[theme][token];
  if (!value) throw new Error(`tokens.css: ${token} is not set in the ${theme} theme`);
  return parse(value);
}

/** Every `color:`/`fill:` token in the styles, so a new text colour cannot skip this test. */
function textTokensInStyles(): Set<string> {
  const found = new Set<string>();
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith('.css')) {
        for (const [, token] of readFileSync(path, 'utf8').matchAll(/(?:^|[\s;{])(?:color|fill)\s*:\s*var\((--[\w-]+)/g)) if (token) found.add(token);
      }
    }
  };
  walk(stylesDir);
  return found;
}

describe('panel text contrast (WCAG AA)', () => {
  it('reads both themes from tokens.css', () => {
    for (const theme of THEMES) expect(Object.keys(themes[theme]).length, theme).toBeGreaterThan(20);
  });

  for (const theme of THEMES) {
    describe(`${theme} theme`, () => {
      it(`text colours reach ${TEXT_MIN}:1 on every background`, () => {
        const low: string[] = [];
        for (const text of TEXT)
          for (const bg of BACKGROUNDS) {
            const ratio = contrast(color(theme, text), color(theme, bg));
            if (ratio < TEXT_MIN) low.push(`${text} on ${bg}: ${ratio.toFixed(2)}`);
          }
        expect(low).toEqual([]);
      });

      it(`badge text reaches ${TEXT_MIN}:1 on its own soft fill`, () => {
        const low: string[] = [];
        for (const [text, soft] of Object.entries(ON_SOFT))
          for (const bg of BACKGROUNDS) {
            const fill = over(color(theme, soft), color(theme, bg));
            const ratio = contrast(color(theme, text), fill);
            if (ratio < TEXT_MIN) low.push(`${text} on ${soft} over ${bg}: ${ratio.toFixed(2)}`);
          }
        expect(low).toEqual([]);
      });

      it(`button text reaches ${TEXT_MIN}:1 on its fill`, () => {
        for (const [text, fill] of ON_FILL) expect(contrast(color(theme, text), color(theme, fill)), `${text} on ${fill}`).toBeGreaterThanOrEqual(TEXT_MIN);
      });

      it(`icon and border colours reach ${MARK_MIN}:1`, () => {
        for (const mark of MARKS)
          for (const bg of BACKGROUNDS) expect(contrast(color(theme, mark), color(theme, bg)), `${mark} on ${bg}`).toBeGreaterThanOrEqual(MARK_MIN);
      });

      it('keeps the text steps in order: fg-1 > fg-2 > fg-3 > fg-4 > fg-faint', () => {
        const page = color(theme, '--bg-0');
        const steps = ['--fg-1', '--fg-2', '--fg-3', '--fg-4', '--fg-faint'].map((t) => contrast(color(theme, t), page));
        for (let i = 1; i < steps.length; i++) expect(steps[i - 1] as number, `step ${i}`).toBeGreaterThan((steps[i] as number) * 1.1);
      });
    });
  }

  it('every colour the styles use for text is checked above or exempt with a reason', () => {
    const unchecked = [...textTokensInStyles()].filter((t) => !TEXT.includes(t) && !(t in EXEMPT) && t !== '--on-accent');
    expect(unchecked).toEqual([]);
  });
});
