import { describe, expect, it } from 'vitest';
import { HOST_ENUM_VALUES, HOST_ENUMS, HOST_REQUEST_VALUES, HOST_RPC, HOST_SERVICE, type HostEnumKind } from '../src/host/contract';
import {
  baselineText,
  BinaryScanner,
  catalogMessages,
  compareScan,
  compareVersions,
  dictionaryMissing,
  englishCatalogPath,
  hasToken,
  pickBaseline,
  scanUi,
  selectorAlternatives,
  selectorTokens,
  stringLiterals,
  textHash,
  toBaseline,
  uiStrings,
  windowAssets,
  windowStrings,
  type ScanParts,
} from '../src/host/scan';

const enc = (s: string) => new TextEncoder().encode(s);

/** A language server binary holding everything the contract names, plus `extra`. */
function binaryText(extra: string[] = [], without: string[] = []): string {
  const all = [
    ...HOST_RPC.map((m) => `${HOST_SERVICE}/${m.method}`),
    ...HOST_REQUEST_VALUES,
    ...(Object.entries(HOST_ENUM_VALUES) as [HostEnumKind, string[]][]).flatMap(([k, values]) => values.map((v) => `${HOST_ENUMS[k]}${v}`)),
    ...extra,
  ];
  return `\0${all.filter((s) => !without.some((w) => s.endsWith(w))).join('\0')}\0`;
}

function scanBinary(text: string, chunk = 64): ReturnType<BinaryScanner['result']> {
  const s = new BinaryScanner();
  const bytes = enc(text);
  for (let i = 0; i < bytes.length; i += chunk) s.feed(bytes.subarray(i, i + chunk));
  return s.result();
}

const fineUi = (strings: string[] = [], missing: string[] = []): NonNullable<ScanParts['ui']> => ({
  findings: { anchors: [{ id: 'sidebar', missing: [] }], guards: [], themeVars: [{ name: '--foreground', found: true }] },
  strings,
  dictionaryMissing: missing,
});

describe('reading the window’s code', () => {
  it('reads local scripts and styles with or without the 2.41 cache keys', () => {
    const html = [
      '<link rel="stylesheet" href="/jetbox.css?v=4374f81b" />',
      '<script src="/main.js?v=2247c7df"></script>',
      '<script src="/main.js?v=2247c7df#again"></script>',
      '<script src="/other.mjs"></script><link href="/old.css">',
      '<script src="//elsewhere/main.js"></script><link href="https://elsewhere/main.css">',
      '<img src="/icon.png?name=other.js">',
    ].join('\n');
    expect(windowAssets(html)).toEqual([
      { path: '/jetbox.css?v=4374f81b', script: false },
      { path: '/main.js?v=2247c7df', script: true },
      { path: '/other.mjs', script: true },
      { path: '/old.css', script: false },
    ]);
  });

  it('checks the English catalog without treating message metadata as interface text', () => {
    expect(englishCatalogPath('/main.js', 'const label = "Accept all"')).toBeNull();
    expect(englishCatalogPath('/main.js?other=1&v=2247c7df', '"/i18n/"')).toBe('/i18n/en.json?v=2247c7df');
    expect(englishCatalogPath('/main.js', '"/i18n/"')).toBe('/i18n/en.json');
    const messages = catalogMessages(JSON.stringify({ 100: { message: 'Accept all' }, 101: { message: 'New $ITEM$', placeholders: { ITEM: { content: 'Other' } } } }));
    expect(messages).toEqual(['Accept all', 'New $ITEM$']);
    expect(windowStrings(['const s = "Keep"'], messages)).toEqual(['Accept all', 'Keep']);
    expect(dictionaryMissing(['Accept all', 'Other', 'Keep'], 'const s = "Keep"', messages)).toEqual(['Other']);
    expect(() => catalogMessages('{}')).toThrow(/no messages/);
  });

  it('takes what a selector needs from it', () => {
    expect(selectorTokens('[data-testid="conversation-row-sidebar"] .agy-user-bubble')).toEqual(['conversation-row-sidebar', 'agy-user-bubble']);
    expect(selectorTokens('body[data-agy-font]')).toEqual(['data-agy-font']);
    expect(selectorTokens('[aria-label^="Model"].agy-x')).toEqual(['aria-label', 'Model', 'agy-x']);
    // A dot inside an attribute value is not a class.
    expect(selectorTokens('[data-testid="a.b"]')).toEqual(['a.b']);
  });

  it('needs one selector of a list, as each Antigravity version names the part', () => {
    expect(selectorAlternatives('[data-testid*="terminal-surface"],[data-testid="terminal-tab-surface"]')).toEqual(['[data-testid*="terminal-surface"]', '[data-testid="terminal-tab-surface"]']);
    expect(selectorAlternatives('[aria-label="a, b"], :is(.x, .y) .z')).toEqual(['[aria-label="a, b"]', ':is(.x, .y) .z']);
    const guard = '[data-testid*="terminal-surface"],[data-testid="terminal-tab-surface"]';
    const missing = (code: string) => scanUi(code).guards.find((g) => g.selector === guard)?.missing;
    expect(missing('x={"data-testid":"terminal-tab-surface"}'), '2.39').toEqual([]);
    expect(missing('x={"data-testid":"agent-terminal-surface"}'), '2.38').toEqual([]);
    expect(missing('x={"data-testid":"terminal-active"}'), 'neither').toEqual(['terminal-surface', 'terminal-tab-surface']);
  });

  it('finds a test id built from a template at run time', () => {
    expect(hasToken('x=`conversation-row-${b}`;y="sidebar"', 'conversation-row-sidebar')).toBe(true);
    expect(hasToken('x="conversation-row-"+b;y=\'sidebar\'', 'conversation-row-sidebar')).toBe(true);
    expect(hasToken('x=`conversation-row-${b}`', 'conversation-row-sidebar')).toBe(false);
    expect(hasToken('<div data-testid="plain">', 'plain')).toBe(true);
  });

  it('checks the content areas and model picker shipped by each Antigravity version', () => {
    const old = scanUi('', '2.39.0');
    const current = scanUi('', '2.40.0');
    for (const id of ['teammate-message-bubble', 'session-ref-title']) {
      expect(old.guards.some((g) => g.missing.includes(id))).toBe(true);
      expect(current.guards.some((g) => g.missing.includes(id))).toBe(false);
    }
    for (const id of ['queued-message-drag-overlay', 'data-queued-msg-id', 'project-invite-row-']) {
      expect(old.guards.some((g) => g.missing.includes(id))).toBe(false);
      expect(current.guards.some((g) => g.missing.includes(id))).toBe(true);
    }
    expect(old.anchors.some((a) => a.id === 'modelPicker')).toBe(false);
    expect(current.anchors.find((a) => a.id === 'modelPicker')?.missing).toContain('model-selector-picker-row');
  });

  it('keeps interface text and leaves code, classes and ids out', () => {
    const code = `const a="Accept all",b="flex items-center",c='Worked for',d="FOO_BAR",e="camelCaseId",f="https://x.y",g=\`Load older\`,h="a",i="12px",j="Say \\"hi\\"";`;
    expect(uiStrings(code)).toEqual(['Accept all', 'Load older', 'Say "hi"', 'Worked for']);
  });

  it('stays in step with the quotes after short strings and templates', () => {
    const code = 'a="",b="/",c=`x${y}z`,d="Keep this",e=`${n} more`,f=`Two\nlines`,g="Then this"';
    expect(uiStrings(code)).toEqual(['Keep this', 'Then this', 'Two\nlines']);
  });

  it('reads past quotes in regular expressions, comments and template expressions', () => {
    const code = [
      'a=/["\'`]/g.test(x),b=c/2/1,d="After regex"',
      '/* it\'s a comment */ e="After comment" // don\'t',
      'f=`${g({h:"Inside expression"})} tail`,i="After template"',
      'if(x)return/"/.test(y);j="After return regex"',
      'k=`outer ${`inner ${"deep"}`} end`,l="After nesting"',
      'm=[a][0]/2,n="After division"',
    ].join('\n');
    const literals = [...stringLiterals(code)];
    expect(literals).toEqual(expect.arrayContaining(['After regex', 'After comment', 'Inside expression', 'After template', 'After return regex', 'deep', 'After nesting', 'After division']));
    expect(literals.some((l) => /comment|don't|return|\/2/.test(l) && !l.startsWith('After'))).toBe(false);
  });

  it('finds dictionary text written raw or escaped', () => {
    expect(dictionaryMissing(['Accept all', 'Say "hi"', 'Gone'], 'x="Accept all";y="Say \\"hi\\""')).toEqual(['Gone']);
  });

  it('hashes text the same way every time', () => {
    expect(textHash('Accept all')).toMatch(/^[0-9a-f]{8}$/);
    expect(textHash('Accept all')).toBe(textHash('Accept all'));
    expect(textHash('Accept all')).not.toBe(textHash('Accept All'));
  });
});

describe('reading the language server’s binary', () => {
  it('finds methods, request values and enum values cut across chunks', () => {
    const text = binaryText(['CORTEX_STEP_STATUS_SOMETHING_NEW']);
    const statuses = HOST_ENUM_VALUES.stepStatus ?? [];
    for (const chunk of [7, 64, 1000, 1 << 20]) {
      const r = scanBinary(text, chunk);
      expect(Object.values(r.rpc).every(Boolean), `chunk ${chunk}`).toBe(true);
      expect(Object.values(r.requestValues).every(Boolean), `chunk ${chunk}`).toBe(true);
      expect(r.enums.stepStatus, `chunk ${chunk}`).toEqual(expect.arrayContaining([...statuses, 'SOMETHING_NEW']));
      // Never a value cut short at a chunk's end.
      expect(r.enums.stepStatus!.filter((v) => !statuses.includes(v) && v !== 'SOMETHING_NEW'), `chunk ${chunk}`).toEqual([]);
    }
  });

  it('does not read a bare prefix glued to the next string as a value', () => {
    // Antigravity 2.39 keeps "CORTEX_STEP_TYPE_" right before "Manage Membership".
    for (const chunk of [5, 64, 1 << 20]) {
      expect(scanBinary('\0CORTEX_STEP_TYPE_Manage Membership\0CORTEX_STEP_TYPE_MOVE\x10', chunk).enums.stepType, `chunk ${chunk}`).toEqual(['MOVE']);
      // A value that is also glued somewhere still counts once it is seen on its own.
      expect(scanBinary('\0CORTEX_STEP_TYPE_MOVEabc\0CORTEX_STEP_TYPE_MOVE\x10', chunk).enums.stepType, `chunk ${chunk}`).toEqual(['MOVE']);
    }
  });

  it('tells a family from a longer name that contains its prefix', () => {
    const r = scanBinary('\0XCORTEX_STEP_STATUS_NOT_ONE\0CORTEX_STEP_STATUS_DONE\0');
    expect(r.enums.stepStatus).toEqual(['DONE']);
  });
});

describe('comparing with an earlier version', () => {
  const base = toBaseline({
    version: '2.38.0',
    ui: fineUi(['Accept all', 'Old text']),
    binary: scanBinary(binaryText(['CORTEX_STEP_STATUS_RETIRED'])),
    now: new Date('2026-12-01T00:00:00Z'),
  });

  it('finds nothing wrong when everything is there', () => {
    const r = compareScan({ version: '2.39.0', ui: fineUi(['Accept all']), binary: scanBinary(binaryText()) }, base);
    expect(r).toMatchObject({ version: '2.39.0', against: '2.38.0', problems: [], skipped: [], newText: [], dictionaryGone: [] });
    expect(r.enumsRemoved).toEqual({ stepStatus: ['RETIRED'] });
  });

  it('names each thing ZeroG uses that is gone', () => {
    const ui = fineUi();
    ui.findings.anchors = [{ id: 'sidebar', missing: ['conversation-row-sidebar'] }];
    ui.findings.themeVars = [{ name: '--foreground', found: false }];
    const method = HOST_RPC[0]!.method;
    const r = compareScan({ version: '2.39.0', ui, binary: scanBinary(binaryText([], [`/${method}`, 'CORTEX_STEP_STATUS_DONE'])) }, base);
    expect(r.problems).toEqual(
      expect.arrayContaining([
        'window part sidebar: conversation-row-sidebar not found',
        'theme variable --foreground not found',
        `method ${method} not found`,
        'enum value CORTEX_STEP_STATUS_DONE not found',
      ]),
    );
  });

  it('lists new enum values, new untranslated text and reworded dictionary entries', () => {
    const r = compareScan(
      {
        version: '2.39.0',
        ui: fineUi(['Accept all', 'Brand new', 'Already translated'], ['Old text']),
        binary: scanBinary(binaryText(['CORTEX_STEP_STATUS_PAUSED', 'SIDECAR_STATUS_SLEEPING'])),
        translated: (t) => t === 'Already translated',
      },
      base,
    );
    expect(r.enumsAdded).toEqual({ stepStatus: ['PAUSED'], sidecarStatus: ['SLEEPING'] });
    expect(r.newText).toEqual(['Brand new']);
    expect(r.dictionaryGone).toEqual(['Old text']);
  });

  it('says what it could not read', () => {
    expect(compareScan({ version: '2.39.0' }, null)).toMatchObject({ against: null, problems: [], skipped: ['window code', 'language server binary'] });
  });

  it('keeps hashes, not the text itself, and saves them on one line', () => {
    expect(base.uiStrings).toEqual([textHash('Accept all'), textHash('Old text')].sort());
    const text = baselineText(base);
    expect(JSON.parse(text)).toEqual(base);
    expect(text).not.toMatch(/Old text|Accept all/);
    expect(text.split('\n').filter((l) => l.includes('"uiStrings"'))).toHaveLength(1);
    expect(text.endsWith('}\n')).toBe(true);
  });
});

describe('picking the baseline', () => {
  it('orders versions by number', () => {
    expect(compareVersions('2.100.0', '2.38.0')).toBeGreaterThan(0);
    expect(compareVersions('2.38.0', '2.38.0')).toBe(0);
    expect(compareVersions('2.38', '2.38.1')).toBeLessThan(0);
  });

  it('takes the newest earlier version, else the newest other, else the same', () => {
    expect(pickBaseline('2.40.0', ['2.38.0', '2.41.0', '2.39.1'])).toBe('2.39.1');
    expect(pickBaseline('2.37.0', ['2.38.0', '2.39.0'])).toBe('2.39.0');
    expect(pickBaseline('2.38.0', ['2.38.0'])).toBe('2.38.0');
    expect(pickBaseline('2.38.0', [])).toBeNull();
  });
});
