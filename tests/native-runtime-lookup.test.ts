// @vitest-environment happy-dom
// The translation runtime looks a string up only among the templates that could match it, and
// never for text it keeps out. The output has to be exactly what trying every template gave.
import { afterEach, describe, expect, it } from 'vitest';
import { runtimeSource } from '../src/native/bridge';
import { translationFor } from '../src/native/i18n';
import type { NativeRuntimeApi, RuntimeConfig } from '../src/native/runtime';
import { LOCALES } from '../src/shared/api/settings';

const api = () => (globalThis as unknown as { __zerogNative?: NativeRuntimeApi }).__zerogNative;

afterEach(() => {
  api()?.dispose();
  document.body.innerHTML = '';
});

/** Strings a template could have been written for: its pattern with sample values in the groups. */
function samples(source: string): string[] {
  const body = source.replace(/^\^/, '').replace(/\$$/, '');
  const fill = (value: string) =>
    body
      .replace(/\(\?:([^()|]*)\|[^()]*\)/g, '$1')
      .replace(/\((?:\\d\+|\[\\d[^\]]*\]\+)\)/g, '3')
      .replace(/\(\.\+\??\)|\(\.\*\??\)|\(\[\^[^\]]*\]\+\)/g, value)
      .replace(/\\s\+|\\s\*|\\s/g, ' ')
      .replace(/\\d\+|\\d/g, '7')
      .replace(/\(([^()|]*)\)/g, '$1')
      .replace(/(\w)\?/g, '$1')
      .replace(/\\(.)/g, '$1');
  return [fill('Settings'), fill('2h 5m'), fill('Gemini 3 Pro')];
}

/** The corpus in the page, translated by a runtime with these tables; what each string became. */
function run(translate: NonNullable<RuntimeConfig['translate']>, corpus: string[]): string[] {
  document.body.innerHTML = corpus.map((_, i) => `<p id="s${i}"></p>`).join('');
  corpus.forEach((s, i) => {
    document.getElementById(`s${i}`)!.textContent = s;
  });
  (0, eval)(runtimeSource({ version: 't', translate }));
  const out = corpus.map((_, i) => document.getElementById(`s${i}`)!.textContent!);
  api()?.dispose();
  return out;
}

describe('template lookup by first character', () => {
  it.each(LOCALES.filter((l) => l !== 'en'))('translates exactly what trying every template did (%s)', (lang) => {
    const translate = translationFor(lang);
    if (!translate) return;
    const corpus = [...new Set(translate.templates.flatMap(([source]) => samples(source)))].filter((s) => /[A-Za-z]/.test(s) && !s.includes('\n'));
    // Text the templates were written for, and text that only looks like it.
    const all = [...corpus, ...corpus.map((s) => s.toLowerCase()), ...corpus.map((s) => ` ${s.toUpperCase()}`)];
    const bucketed = run(translate, all);
    // "(?:)" in front matches the same strings but hides the first character: every template is tried, in order.
    const linear = run({ ...translate, templates: translate.templates.map(([source, flags, out]) => [`(?:)${source}`, flags, out]) }, all);
    expect(bucketed).toEqual(linear);
    expect(bucketed.filter((s, i) => s !== all[i]).length).toBeGreaterThan(corpus.length / 3);
  });
});

describe('kept-out text', () => {
  it('is left alone without being looked up, also when it moves into view later', async () => {
    const cfg: RuntimeConfig = { version: 't', translate: { lang: 'zh-CN', dict: { Settings: '设置' }, templates: [['^Open (.+)$', '', '打开{1|t}']], units: {} } };
    document.body.innerHTML = '<a href="/c/11111111-2222-4333-8444-555555555555"><span id="title">Settings</span></a><div contenteditable="true"><p id="draft">Open Settings</p></div><p id="ui">Open Settings</p>';
    (0, eval)(runtimeSource(cfg));
    expect(document.getElementById('title')!.textContent).toBe('Settings');
    expect(document.getElementById('draft')!.textContent).toBe('Open Settings');
    expect(document.getElementById('ui')!.textContent).toBe('打开设置');
    // The same element asked again (new text from React): still kept out.
    document.getElementById('title')!.firstChild!.nodeValue = 'Settings';
    document.getElementById('title')!.append(document.createTextNode(''));
    await new Promise((r) => setTimeout(r, 0));
    expect(document.getElementById('title')!.textContent).toBe('Settings');
  });
});
