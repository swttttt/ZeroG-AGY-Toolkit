import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { Window } from 'happy-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { decodeXmlEntities, isPreviewableFile, openZip, parseDelimited, parseDocx, parseXlsx, previewLocalFile } from '../src/core/file-preview';
import { enhanceConfig, EXTERNAL_PLUGIN_ROOTS } from '../src/native/enhance';
import { nativeEnhance, type EnhanceApi } from '../src/native/enhance-runtime';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import { EXT_ROOT_ATTR, loadExtensionRegistry, ZEROG_PUBLIC_THEME_VARS } from '../src/shared/extensions';
import type { NativeFeed } from '../src/shared/api';

const wait = (ms = 220) => new Promise((r) => setTimeout(r, ms));

/**
 * Builds a valid standard Deflate ZIP buffer in memory (for .xlsx and .docx tests).
 * `declaredSize` writes that uncompressed size into the headers instead of the real one, as a zip bomb does.
 */
function buildZip(files: Record<string, string | Buffer>, declaredSize?: number): Buffer {
  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  let offset = 0;

  for (const [name, content] of Object.entries(files)) {
    const nameBuf = Buffer.from(name, 'utf8');
    const raw = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
    const comp = deflateRawSync(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(declaredSize ?? raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuf, comp);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 8);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(comp.length, 20);
    cd.writeUInt32LE(declaredSize ?? raw.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    cdParts.push(cd, nameBuf);

    offset += local.length + nameBuf.length + comp.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 8);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

describe('M5: offline Office (.xlsx/.csv/.tsv/.docx) and HTML preview', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('parses CSV/TSV with quoted commas and escaped quotes', () => {
    expect(isPreviewableFile('/tmp/report.xlsx')).toBe(true);
    expect(isPreviewableFile('/tmp/data.csv')).toBe(true);
    expect(isPreviewableFile('/tmp/spec.docx')).toBe(true);
    expect(isPreviewableFile('/tmp/index.html')).toBe(true);
    expect(isPreviewableFile('/tmp/app.png')).toBe(false);

    const csv = parseDelimited('Name,Note,Score\r\n"Alice, Jr.","Says ""hi""",98\r\nBob,Plain,85\n', ',');
    expect(csv.headers).toEqual(['Name', 'Note', 'Score']);
    expect(csv.rows).toEqual([
      ['Alice, Jr.', 'Says "hi"', '98'],
      ['Bob', 'Plain', '85'],
    ]);

    const tsv = parseDelimited('Key\tValue\nlang\tzh-CN\n', '\t');
    expect(tsv.headers).toEqual(['Key', 'Value']);
    expect(tsv.rows).toEqual([['lang', 'zh-CN']]);
  });

  it('keeps blank Excel cells in place, including styled cells, empty shared strings and empty rows', async () => {
    const [sheet] = await parseXlsx(buildZip({
      'xl/sharedStrings.xml': '<sst><si/><si><t>Title</t></si><si><r><t>Hi</t></r><rPh sb="0" eb="1"><t>pronunciation</t></rPh></si></sst>',
      'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row/><row><c t="s"><v>1</v></c><c/><c><v>End</v></c></row>' +
        '<row><c r="A3" s="2"/><c r="B3" t="s"><v>2</v></c><c r="C3" t="b"><v>0</v></c></row>' +
        '<row><c t="b"/><c t="inlineStr"><is><t/></is></c><c><v>7</v></c></row></sheetData></worksheet>',
    }));
    expect(sheet).toMatchObject({ headers: ['Title', '', 'End'], rows: [['', 'Hi', 'FALSE'], ['', '', '7']], totalRows: 2 });
  });

  it('preserves Word tabs and breaks and never lets a blank paragraph swallow a table', async () => {
    const doc = await parseDocx(buildZip({
      'word/document.xml': '<w:document><w:body><w:p/><w:tbl><w:tr><w:tc><w:p/></w:tc><w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' +
        '<w:p><w:r><w:t>A</w:t><w:tab/><w:t>B</w:t><w:br/><w:t>1 &amp; 2</w:t><w:cr/><w:t>C</w:t></w:r></w:p></w:body></w:document>',
    }));
    expect(doc.blocks).toEqual([{ kind: 'table', rows: [['', 'B']] }, { kind: 'paragraph', text: 'A\tB\n1 & 2\nC' }]);
  });

  it('decodes XML only once and tolerates invalid numeric references', () => {
    expect(decodeXmlEntities('&#38;lt; &#x26;#65; &#x1F600; &#1114112; &#xD800;')).toBe('&lt; &#65; 😀 � �');
  });

  it('caps Word tables in both dimensions and keeps the paragraphs that follow', async () => {
    const row = (n: number) => '<w:tr>' + '<w:tc><w:p><w:r><w:t>x</w:t></w:r></w:p></w:tc>'.repeat(n) + '</w:tr>';
    const doc = await parseDocx(buildZip({ 'word/document.xml': '<w:tbl>' + row(61) + row(1).repeat(500) + '</w:tbl><w:p><w:r><w:t>After</w:t></w:r></w:p>' }));
    expect(doc.truncated).toBe(true);
    const table = doc.blocks[0];
    expect(table?.kind).toBe('table');
    if (table?.kind === 'table') {
      expect(table.rows).toHaveLength(500);
      expect(table.rows[0]).toHaveLength(60);
    }
    expect(doc.blocks[1]).toEqual({ kind: 'paragraph', text: 'After' });
  });

  it('reports omitted columns and counts rows with data only beyond the column limit', async () => {
    expect(parseDelimited('h\n' + ','.repeat(60) + 'hidden', ',')).toMatchObject({ totalRows: 1, truncated: true });
    expect(parseDelimited('h\n' + ','.repeat(59) + 'shown', ',')).toMatchObject({ totalRows: 1, truncated: false });
    const [sheet] = await parseXlsx(buildZip({
      'xl/worksheets/sheet1.xml': '<worksheet><row><c><v>h</v></c></row><row><c r="BI2"><v>hidden</v></c></row></worksheet>',
    }));
    expect(sheet).toMatchObject({ headers: ['h'], totalRows: 1, truncated: true });
  });

  it('cuts HTML previews at the UTF-8 byte limit without splitting characters', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-preview-'));
    dirs.push(dir);
    const path = join(dir, 'utf8.html');
    const limit = 2 * 1024 * 1024;
    writeFileSync(path, '界'.repeat(Math.ceil(limit / 3)));
    const preview = await previewLocalFile(path);
    expect(preview.kind).toBe('html');
    if (preview.kind !== 'html') return;
    expect(preview.truncated).toBe(true);
    expect(preview.html.length).toBe(Math.floor(limit / 3));
    expect(preview.html.endsWith('界')).toBe(true);
  });

  it('parses multi-sheet .xlsx workbooks and .docx documents offline without external deps', async () => {
    const xlsxBuf = buildZip({
      'xl/workbook.xml':
        '<workbook><sheets><sheet name="Sales" r:id="rId1"/><sheet name="Meta" r:id="rId2"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
      'xl/sharedStrings.xml': '<sst><si><t>Item</t></si><si><t>Qty</t></si><si><t>Apple &amp; Pear</t></si></sst>',
      'xl/worksheets/sheet1.xml':
        '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>42</v></c></row></sheetData></worksheet>',
      'xl/worksheets/sheet2.xml':
        '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Owner</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>ZeroG</t></is></c></row></sheetData></worksheet>',
    });
    const sheets = await parseXlsx(xlsxBuf);
    expect(sheets).toHaveLength(2);
    expect(sheets[0]).toMatchObject({ name: 'Sales', headers: ['Item', 'Qty'], rows: [['Apple & Pear', '42']] });
    expect(sheets[1]).toMatchObject({ name: 'Meta', headers: ['Owner'], rows: [['ZeroG']] });

    const docxBuf = buildZip({
      'word/document.xml':
        '<w:document><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Architecture</w:t></w:r></w:p><w:p><w:r><w:t>Hello &amp; welcome.</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Col1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Col2</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>',
    });
    const doc = await parseDocx(docxBuf);
    expect(doc.blocks).toEqual([
      { kind: 'heading', level: 1, text: 'Architecture' },
      { kind: 'paragraph', text: 'Hello & welcome.' },
      { kind: 'table', rows: [['Col1', 'Col2']] },
    ]);

    const dir = mkdtempSync(join(tmpdir(), 'zerog-preview-'));
    dirs.push(dir);
    const htmlPath = join(dir, 'page.html');
    writeFileSync(htmlPath, '<!doctype html><html><head><title>Local Report</title></head><body><h1>Hi</h1></body></html>');
    const htmlRes = await previewLocalFile(htmlPath);
    expect(htmlRes).toMatchObject({ kind: 'html', title: 'Local Report', truncated: false });

    const xlsxPath = join(dir, 'book.xlsx');
    writeFileSync(xlsxPath, xlsxBuf);
    const xlsxRes = await previewLocalFile(xlsxPath);
    expect(xlsxRes.kind).toBe('table');
    if (xlsxRes.kind === 'table') expect(xlsxRes.sheets).toHaveLength(2);
  });

  it('stops a zip bomb by the bytes it inflates, not the sizes its entries declare', async () => {
    const MiB = 1024 * 1024;
    // Five entries that each say they hold 1 byte but inflate to 15 MiB: 75 MiB in all, over the 64 MiB budget.
    const big = Buffer.alloc(15 * MiB);
    const bomb = buildZip(Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`xl/worksheets/sheet${i + 1}.xml`, big])), 1);
    expect(bomb.length).toBeLessThan(MiB);
    await expect(parseXlsx(bomb)).rejects.toThrow(/Archive exceeds preview safety limit/);
    const one = openZip(bomb);
    await expect((async () => {
      for (const name of one.names) await one.read(name);
    })()).rejects.toThrow(/Archive exceeds preview safety limit/);
    // Reads made at the same time cannot pass the budget together either.
    const all = openZip(bomb);
    await expect(Promise.all(all.names.map((name) => all.read(name)))).rejects.toThrow(/Archive exceeds preview safety limit/);

    // One entry that says 1 byte but inflates past the 16 MiB a single entry may have.
    await expect(parseDocx(buildZip({ 'word/document.xml': Buffer.alloc(17 * MiB) }, 1))).rejects.toThrow(/Archive entry exceeds preview safety limit/);

    // Honest archives under the budget still open, whatever sizes they declare.
    const ok = openZip(buildZip({ 'a.xml': Buffer.alloc(15 * MiB), 'b.xml': '<b/>' }, 0));
    expect(ok.names).toEqual(['a.xml', 'b.xml']);
    expect((await ok.read('a.xml'))?.length).toBe(15 * MiB);
    expect((await ok.read('b.xml'))?.toString('utf8')).toBe('<b/>');
    expect(await ok.read('c.xml')).toBeUndefined();
  });

  it('inflates only the entries a preview reads, and a worksheet several sheets share only once', async () => {
    const MiB = 1024 * 1024;
    // 75 MiB of pictures next to a small document: only the document is inflated, so the 64 MiB budget is never near.
    const image = Buffer.alloc(15 * MiB);
    const docx = buildZip({
      'word/document.xml': '<w:document><w:body><w:p><w:r><w:t>Report</w:t></w:r></w:p></w:body></w:document>',
      ...Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`word/media/image${i + 1}.png`, image])),
    });
    expect((await parseDocx(docx)).blocks).toEqual([{ kind: 'paragraph', text: 'Report' }]);

    // Ten sheets that all point at one 15 MiB worksheet: read once, not 150 MiB.
    const sheet = `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Head</t></is></c></row>${' '.repeat(15 * MiB)}</sheetData></worksheet>`;
    const xlsx = buildZip({
      'xl/workbook.xml': `<workbook><sheets>${Array.from({ length: 10 }, (_, i) => `<sheet name="S${i}" r:id="rId1"/>`).join('')}</sheets></workbook>`,
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/worksheets/sheet1.xml': sheet,
    });
    const sheets = await parseXlsx(xlsx);
    expect(sheets.map((s) => s.name)).toEqual(Array.from({ length: 10 }, (_, i) => `S${i}`));
    expect(sheets.every((s) => s.headers[0] === 'Head' && s.totalRows === 0)).toBe(true);
  });

  it('inflates in the background: the service answers other requests meanwhile', async () => {
    const big = buildZip({ 'word/document.xml': `<w:document><w:body><w:p><w:r><w:t>Big</w:t></w:r></w:p>${' '.repeat(15 * 1024 * 1024)}</w:body></w:document>` });
    const parsed = parseDocx(big).then(() => 'parsed');
    // Inflated on the main thread, the preview would be done before the event loop got a turn.
    const turn = new Promise((r) => setImmediate(() => r('turn')));
    expect(await Promise.race([parsed, turn])).toBe('turn');
    await parsed;
  });

  it('keeps the rows shown and only counts the rest', async () => {
    const csv = parseDelimited(['h1,h2', ...Array.from({ length: 1200 }, (_, i) => `${i},x`)].join('\n'), ',');
    expect(csv).toMatchObject({ headers: ['h1', 'h2'], totalRows: 1200, truncated: true });
    expect(csv.rows).toHaveLength(500);
    expect(csv.rows.at(-1)).toEqual(['499', 'x']);
    const exact = parseDelimited(['h', ...Array.from({ length: 500 }, (_, i) => `${i}`), ''].join('\r\n'), ',');
    expect(exact).toMatchObject({ totalRows: 500, truncated: false });
    expect(exact.rows).toHaveLength(500);
    expect(parseDelimited('', ',')).toMatchObject({ headers: [], rows: [], totalRows: 0, truncated: false });

    // A row past the cut still widens the table, as when every row was kept.
    const row = (n: number, extra = '') => `<row r="${n}"><c r="A${n}"><v>${n - 2}</v></c>${extra}</row>`;
    const rows = Array.from({ length: 700 }, (_, i) => row(i + 2, i === 650 ? `<c r="C${i + 2}" t="inlineStr"><is><t>wide</t></is></c>` : '')).join('');
    const xlsx = buildZip({ 'xl/worksheets/sheet1.xml': `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>n</t></is></c></row>${rows}</sheetData></worksheet>` });
    const [sheet] = await parseXlsx(xlsx);
    expect(sheet).toMatchObject({ name: 'sheet1', headers: ['n', '', ''], totalRows: 700, truncated: true });
    expect(sheet!.rows).toHaveLength(500);
    expect(sheet!.rows[499]).toEqual(['499', '', '']);
  });
});

describe('M5: third-party extension registry & conflict-free contract', () => {
  it('validates plugins/registry.json and includes data-zg-ext-root in observer exclusions', async () => {
    const reg = await loadExtensionRegistry(join(process.cwd(), 'plugins', 'registry.json'));
    expect(reg.schemaVersion).toBe(1);
    expect(reg.conventions.rootAttribute).toBe(EXT_ROOT_ATTR);
    expect(reg.conventions.themeVars).toEqual([...ZEROG_PUBLIC_THEME_VARS]);
    expect(reg.extensions.length).toBeGreaterThanOrEqual(1);
    expect(EXTERNAL_PLUGIN_ROOTS).toContain(`[${EXT_ROOT_ATTR}]`);
  });

  it('lists the built-in panel at the version in package.json', async () => {
    const reg = await loadExtensionRegistry(join(process.cwd(), 'plugins', 'registry.json'));
    const { version } = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as { version: string };
    const panel = reg.extensions.find((e) => e.id === 'zerog-panel');
    expect(panel?.version).toBe(version);
  });
});

describe('M5: in-window native search, inline edit, sidebar project drop & offline preview modal', () => {
  const prev = {
    window: globalThis.window,
    document: globalThis.document,
    location: globalThis.location,
    MutationObserver: globalThis.MutationObserver,
    Element: globalThis.Element,
    HTMLElement: globalThis.HTMLElement,
    Node: globalThis.Node,
    Event: globalThis.Event,
    getComputedStyle: globalThis.getComputedStyle,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    innerWidth: (globalThis as Record<string, unknown>).innerWidth,
    innerHeight: (globalThis as Record<string, unknown>).innerHeight,
  };
  let win: Window | null = null;

  afterEach(() => {
    const g = globalThis as unknown as { __zerogEnhance?: EnhanceApi; __zerogSend?: unknown };
    g.__zerogEnhance?.dispose();
    delete g.__zerogEnhance;
    delete g.__zerogSend;
    win?.close();
    win = null;
    Object.assign(globalThis, prev);
  });

  it('extends native search dialog, enables in-place message edit, drops folder to sidebar, and previews office files', async () => {
    const CID = '11111111-2222-4333-8444-555555555555';
    win = new Window({ url: `https://antigravity.local/c/${CID}` });
    win.document.body.innerHTML = `
      <aside id="sb">
        <div data-testid="conversation-row-sidebar" data-cascade-id="${CID}"><div><span class="truncate">Demo</span></div></div>
      </aside>
      <div role="dialog" id="native-dlg">
        <input id="native-search-input" type="search" placeholder="Search conversations" />
      </div>
      <div data-testid="autoscroll-viewport">
        <div data-testid="user-message"><div data-testid="user-message-content">Second question here</div></div>
        <div data-testid="planner-response-text">
          <a id="xlsx-link" href="file:///tmp/report.xlsx">report.xlsx</a>
        </div>
      </div>
      <div style="position:relative">
        <div data-testid="agent-input-box">
          <div id="composer" contenteditable="true"></div>
          <div style="display:flex"><button data-testid="model-selector-trigger" aria-label="Gemini">Gemini</button></div>
        </div>
      </div>
    `;
    Object.assign(globalThis, {
      window: win,
      document: win.document,
      location: win.location,
      MutationObserver: win.MutationObserver,
      Element: win.Element,
      HTMLElement: win.HTMLElement,
      Node: win.Node,
      Event: win.Event,
      getComputedStyle: win.getComputedStyle.bind(win),
      requestAnimationFrame: win.requestAnimationFrame.bind(win),
      cancelAnimationFrame: win.cancelAnimationFrame.bind(win),
      innerWidth: 1280,
      innerHeight: 800,
    });

    const sent: Array<{ id?: number; op: string; args?: Record<string, unknown> }> = [];
    (globalThis as unknown as Record<string, unknown>).__zerogSend = (raw: string) => {
      const msg = JSON.parse(raw) as { id?: number; op: string; args?: Record<string, unknown> };
      sent.push(msg);
      const api = (globalThis as unknown as { __zerogEnhance: EnhanceApi }).__zerogEnhance;
      if (msg.op === 'palette' && msg.id) {
        api.reply(msg.id, true, {
          sessions: [],
          hits: [{ id: CID, title: 'Demo', step: 3, kind: 'command', text: 'pnpm test --run' }],
        });
      } else if (msg.op === 'forkAtStep' && msg.id) {
        api.reply(msg.id, true, { id: '22222222-2222-4333-8444-555555555555' });
      } else if (msg.op === 'createProject' && msg.id) {
        api.reply(msg.id, true, { ok: true, path: '/tmp/my-app', name: 'my-app' });
      } else if (msg.op === 'previewFile' && msg.id) {
        api.reply(msg.id, true, {
          kind: 'table',
          format: 'xlsx',
          name: 'report.xlsx',
          path: '/tmp/report.xlsx',
          size: 512,
          sheets: [{ name: 'Sheet1', headers: ['ColA'], rows: [['Val1']], totalRows: 1, truncated: false }],
        });
      }
    };

    const cfg = enhanceConfig({ ...DEFAULT_SETTINGS, nativeUi: { ...DEFAULT_SETTINGS.nativeUi, pasteToFile: true } }, '0.5.0', 'darwin')!;
    nativeEnhance(cfg);
    const api = (globalThis as unknown as { __zerogEnhance: EnhanceApi }).__zerogEnhance;
    const feed: NativeFeed = {
      at: new Date().toISOString(),
      quota: null,
      rows: {},
      groups: {},
      conversation: {
        id: CID,
        title: 'Demo',
        state: 'idle',
        stepCount: 5,
        turns: 2,
        marks: { starred: false, pinned: false },
        summaries: [{ index: 1, key: 'Second question here', step: 2, endStep: 4, steps: 3, tools: {}, errors: 0 }],
      },
    };
    api.feed(feed);
    await wait(240);

    // 1. Public --zg-* CSS theme variables exported on :root
    const cssText = document.querySelector('style[data-zg="style"]')?.textContent ?? '';
    for (const v of ZEROG_PUBLIC_THEME_VARS) expect(cssText).toContain(v);

    // 2. Native search dialog full-text extension
    const searchInput = document.getElementById('native-search-input') as HTMLInputElement;
    searchInput.value = 'pnpm test';
    searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(240);
    const nsTray = document.querySelector('[data-zg="native-search"]');
    expect(nsTray?.textContent).toContain('pnpm test --run');
    expect(nsTray?.textContent).toContain('command');

    // 3. In-place message editing -> calls forkAtStep
    const editBtn = document.querySelector('[data-zg="msg-edit"]') as HTMLButtonElement;
    expect(editBtn).not.toBeNull();
    editBtn.click();
    const ta = document.querySelector('[data-zg="msg-editbox"] textarea') as HTMLTextAreaElement;
    expect(ta.value).toBe('Second question here');
    ta.value = 'Edited second question';
    const branchBtn = document.querySelector('.zg-editbox__btn--pri') as HTMLButtonElement;
    branchBtn.click();
    await wait(50);
    expect(sent.some((m) => m.op === 'forkAtStep' && m.args?.step === 1)).toBe(true);

    // 4. Sidebar folder drop -> calls createProject
    const sb = document.getElementById('sb')!;
    const drop = (trusted: boolean) => {
      const dropEv = new Event('drop', { bubbles: true, cancelable: true }) as Event & { dataTransfer?: unknown };
      dropEv.dataTransfer = {
        files: [],
        types: ['text/uri-list'],
        getData: (k: string) => (k === 'text/uri-list' ? 'file:///tmp/my-app' : ''),
      };
      // happy-dom has no isTrusted of its own.
      Object.defineProperty(dropEv, 'isTrusted', { value: trusted });
      sb.dispatchEvent(dropEv);
    };
    // A drop a script in the page made up opens nothing…
    drop(false);
    await wait(50);
    expect(sent.some((m) => m.op === 'createProject')).toBe(false);
    // …the user's own does.
    drop(true);
    await wait(50);
    expect(sent.some((m) => m.op === 'createProject' && m.args?.path === '/tmp/my-app')).toBe(true);

    // 5. Offline preview modal from file hover bar on .xlsx link
    const link = document.getElementById('xlsx-link')!;
    link.dispatchEvent(new Event('mouseover', { bubbles: true }));
    await wait(230);
    const barBtns = [...document.querySelectorAll('[data-zg="filebar"] button')];
    expect(barBtns.length).toBeGreaterThanOrEqual(5); // Preview + Open + Reveal + Copy + Insert
    (barBtns[0] as HTMLButtonElement).click();
    await wait(60);
    const modalEl = document.querySelector('[data-zg="preview-modal"]');
    expect(modalEl?.textContent).toContain('ColA');
    expect(modalEl?.textContent).toContain('Val1');
  });

  it('previews local HTML offline: a CSP that blocks the network comes before anything the page loads', async () => {
    win = new Window({ url: 'https://antigravity.local/' });
    win.document.body.innerHTML = `
      <div data-testid="planner-response-text">
        <a id="with-doctype" href="file:///tmp/report.html">report.html</a>
        <a id="no-doctype" href="file:///tmp/frag.htm">frag.htm</a>
      </div>
    `;
    Object.assign(globalThis, {
      window: win,
      document: win.document,
      location: win.location,
      MutationObserver: win.MutationObserver,
      Element: win.Element,
      HTMLElement: win.HTMLElement,
      Node: win.Node,
      Event: win.Event,
      getComputedStyle: win.getComputedStyle.bind(win),
      requestAnimationFrame: win.requestAnimationFrame.bind(win),
      cancelAnimationFrame: win.cancelAnimationFrame.bind(win),
      innerWidth: 1280,
      innerHeight: 800,
    });
    const pages: Record<string, string> = {
      '/tmp/report.html':
        '<!DOCTYPE html>\n<html><head><title>Report</title><link rel="stylesheet" href="https://cdn.example/x.css"></head><body><img src="https://tracker.example/p.gif"></body></html>',
      '/tmp/frag.htm': '<p style="color:red">Hi</p><img src="http://tracker.example/q.gif">',
    };
    (globalThis as unknown as Record<string, unknown>).__zerogSend = (raw: string) => {
      const msg = JSON.parse(raw) as { id?: number; op: string; args?: { path?: string } };
      if (msg.op !== 'previewFile' || !msg.id) return;
      const path = msg.args?.path ?? '';
      const api = (globalThis as unknown as { __zerogEnhance: EnhanceApi }).__zerogEnhance;
      api.reply(msg.id, true, { kind: 'html', format: 'html', name: path.split('/').pop(), path, size: 100, html: pages[path], truncated: false });
    };
    nativeEnhance(enhanceConfig(DEFAULT_SETTINGS, '0.6.2', 'darwin')!);

    const srcdocOf = async (linkId: string): Promise<string> => {
      document.getElementById(linkId)!.dispatchEvent(new Event('mouseover', { bubbles: true }));
      await wait(230);
      (document.querySelector('[data-zg="filebar"] button') as HTMLButtonElement).click();
      await wait(60);
      const frame = document.querySelector('[data-zg="preview-modal"] iframe') as HTMLIFrameElement;
      expect(frame.getAttribute('sandbox')).toBe('');
      const doc = frame.getAttribute('srcdoc') ?? '';
      document.dispatchEvent(new win!.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }) as unknown as Event);
      document.querySelector('[data-zg="preview-modal"]')?.remove();
      await wait(30);
      return doc;
    };
    const cspOf = (doc: string) => /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(doc)?.[1] ?? '';

    const full = await srcdocOf('with-doctype');
    // After the doctype (so the page keeps standards mode), before the first thing that could load.
    expect(full.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(full.indexOf('Content-Security-Policy')).toBeLessThan(full.indexOf('<html>'));
    expect(full.indexOf('Content-Security-Policy')).toBeLessThan(full.indexOf('https://cdn.example'));
    expect(full).toContain('<img src="https://tracker.example/p.gif">');
    const policy = cspOf(full).split(';').map((d) => d.trim());
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain('img-src data: blob:');
    expect(policy).toContain("style-src 'unsafe-inline'");
    expect(policy).toContain("base-uri 'none'");
    expect(policy).toContain("form-action 'none'");
    // Nothing that names a network scheme or host is allowed.
    expect(cspOf(full)).not.toMatch(/https?:|\*|'self'/);

    const frag = await srcdocOf('no-doctype');
    expect(frag.startsWith('<meta http-equiv="Content-Security-Policy"')).toBe(true);
    expect(frag).toContain('<p style="color:red">Hi</p>');
  });
});
