import { existsSync, mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FontCatalog, fontRoots, groupFaces, readFontFile, readNames, scanFonts } from '../src/server/fonts';
import { createLogger } from '../src/server/logger';
import { createRoutes, type RouteDeps } from '../src/server/routes';
import { SettingsStore } from '../src/server/store/settings';

// Font files built here byte by byte: only the tables the scanner reads (name, OS/2, post, fvar).

interface NameRec {
  id: number;
  text: string;
  platform?: number;
  encoding?: number;
  language?: number;
}
interface FaceSpec {
  names: NameRec[];
  weight?: number;
  italic?: boolean;
  mono?: boolean;
  /** OS/2 code page bits: Chinese simplified is bit 18. */
  codePages?: number;
  range2?: number;
  panose0?: number;
  fvar?: { axes: { tag: string; min: number; def: number; max: number }[]; instances?: { nameId: number }[] };
}

const en = (id: number, text: string): NameRec => ({ id, text });

function nameTable(recs: NameRec[]): Buffer {
  const strings: Buffer[] = [];
  const head = Buffer.alloc(6 + recs.length * 12);
  head.writeUInt16BE(0, 0);
  head.writeUInt16BE(recs.length, 2);
  head.writeUInt16BE(head.length, 4);
  let off = 0;
  recs.forEach((r, i) => {
    const platform = r.platform ?? 3;
    const text = platform === 1 ? Buffer.from(r.text, 'latin1') : Buffer.from(r.text, 'utf16le').swap16();
    const at = 6 + i * 12;
    head.writeUInt16BE(platform, at);
    head.writeUInt16BE(r.encoding ?? (platform === 1 ? 0 : 1), at + 2);
    head.writeUInt16BE(r.language ?? (platform === 1 ? 0 : 0x0409), at + 4);
    head.writeUInt16BE(r.id, at + 6);
    head.writeUInt16BE(text.length, at + 8);
    head.writeUInt16BE(off, at + 10);
    strings.push(text);
    off += text.length;
  });
  return Buffer.concat([head, ...strings]);
}

function os2Table(f: FaceSpec): Buffer {
  const b = Buffer.alloc(96);
  b.writeUInt16BE(4, 0);
  b.writeUInt16BE(f.weight ?? 400, 4);
  b[32] = f.panose0 ?? 2;
  b.writeUInt32BE(f.range2 ?? 0, 46);
  b.writeUInt16BE(f.italic ? 1 : 0x40, 62);
  b.writeUInt32BE((f.codePages ?? 1) >>> 0, 78);
  return b;
}

function postTable(mono: boolean): Buffer {
  const b = Buffer.alloc(32);
  b.writeUInt32BE(0x00030000, 0);
  b.writeUInt32BE(mono ? 1 : 0, 12);
  return b;
}

function fvarTable(spec: NonNullable<FaceSpec['fvar']>): Buffer {
  const axisSize = 20;
  const instanceSize = 4 + spec.axes.length * 4;
  const b = Buffer.alloc(16 + spec.axes.length * axisSize + (spec.instances?.length ?? 0) * instanceSize);
  b.writeUInt16BE(1, 0);
  b.writeUInt16BE(16, 4);
  b.writeUInt16BE(2, 6);
  b.writeUInt16BE(spec.axes.length, 8);
  b.writeUInt16BE(axisSize, 10);
  b.writeUInt16BE(spec.instances?.length ?? 0, 12);
  b.writeUInt16BE(instanceSize, 14);
  spec.axes.forEach((a, i) => {
    const at = 16 + i * axisSize;
    b.write(a.tag, at, 'latin1');
    b.writeInt32BE(a.min * 65536, at + 4);
    b.writeInt32BE(a.def * 65536, at + 8);
    b.writeInt32BE(a.max * 65536, at + 12);
  });
  spec.instances?.forEach((inst, i) => b.writeUInt16BE(inst.nameId, 16 + spec.axes.length * axisSize + i * instanceSize));
  return b;
}

/** One sfnt face whose tables start at `base` in the final file. */
function faceBytes(f: FaceSpec, base: number): Buffer {
  const tables: [string, Buffer][] = [
    ['OS/2', os2Table(f)],
    ['name', nameTable(f.names)],
    ['post', postTable(!!f.mono)],
  ];
  if (f.fvar) tables.push(['fvar', fvarTable(f.fvar)]);
  const head = Buffer.alloc(12 + tables.length * 16);
  head.writeUInt32BE(0x00010000, 0);
  head.writeUInt16BE(tables.length, 4);
  let off = base + head.length;
  const bodies: Buffer[] = [];
  tables.forEach(([tag, data], i) => {
    const at = 12 + i * 16;
    head.write(tag, at, 'latin1');
    head.writeUInt32BE(off, at + 8);
    head.writeUInt32BE(data.length, at + 12);
    const padded = Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)]);
    bodies.push(padded);
    off += padded.length;
  });
  return Buffer.concat([head, ...bodies]);
}

const ttf = (f: FaceSpec) => faceBytes(f, 0);

function ttc(faces: FaceSpec[]): Buffer {
  const header = Buffer.alloc(12 + faces.length * 4);
  header.write('ttcf', 0, 'latin1');
  header.writeUInt32BE(0x00010000, 4);
  header.writeUInt32BE(faces.length, 8);
  const parts: Buffer[] = [];
  let off = header.length;
  faces.forEach((f, i) => {
    header.writeUInt32BE(off, 12 + i * 4);
    const bytes = faceBytes(f, off);
    parts.push(bytes);
    off += bytes.length;
  });
  return Buffer.concat([header, ...parts]);
}

const fresh = () => mkdtempSync(join(tmpdir(), 'zerog-fonts-'));
function put(dir: string, name: string, bytes: Buffer): string {
  const p = join(dir, name);
  writeFileSync(p, bytes);
  return p;
}

const YAHEI = (weight: number, legacy: string, sub: string): FaceSpec => ({
  names: [en(1, legacy), en(2, sub), en(16, 'Microsoft YaHei'), { id: 1, text: legacy === 'Microsoft YaHei' ? '微软雅黑' : '微软雅黑 Light', language: 0x0804 }, ...(legacy === 'Microsoft YaHei' ? [] : [{ id: 16, text: '微软雅黑', language: 0x0804 }])],
  weight,
  codePages: 1 | (1 << 18),
});

describe('font files', () => {
  it('reads the family, its local names, weight, coverage and pitch from the headers', async () => {
    const dir = fresh();
    const faces = await readFontFile(put(dir, 'yahei.ttf', ttf(YAHEI(400, 'Microsoft YaHei', 'Regular'))));
    expect(faces).toEqual([{ family: 'Microsoft YaHei', local: { 'zh-CN': '微软雅黑' }, weight: 400, italic: false, mono: false, cjk: true, symbol: false }]);
    const mono = await readFontFile(put(dir, 'mono.ttf', ttf({ names: [en(1, 'Mono Sample')], mono: true, weight: 5 })));
    // A weight of 5 is the old 1–9 scale.
    expect(mono[0]).toMatchObject({ family: 'Mono Sample', mono: true, weight: 500, cjk: false });
  });

  it('prefers the typographic family, and takes a legacy local name only from the regular face', () => {
    const light = readNames(nameTable([en(1, 'Microsoft YaHei Light'), en(16, 'Microsoft YaHei'), { id: 1, text: '微软雅黑 Light', language: 0x0804 }]));
    expect(light.family).toBe('Microsoft YaHei');
    expect(light.local).toEqual({});
    const mac = readNames(nameTable([{ id: 1, text: 'Mac Only', platform: 1 }]));
    expect(mac.family).toBe('Mac Only');
    const onlyLocal = readNames(nameTable([{ id: 1, text: '霞鹜文楷', language: 0x0804 }]));
    expect(onlyLocal.family).toBe('霞鹜文楷');
  });

  it('reads every face of a collection and groups them into one family with its weights', async () => {
    const dir = fresh();
    const faces = await readFontFile(put(dir, 'yahei.ttc', ttc([YAHEI(400, 'Microsoft YaHei', 'Regular'), YAHEI(290, 'Microsoft YaHei Light', 'Regular'), YAHEI(700, 'Microsoft YaHei', 'Bold')])));
    expect(faces.map((f) => f.weight)).toEqual([400, 290, 700]);
    const [family] = groupFaces(faces);
    // The legacy "微软雅黑 Light" never names the family.
    expect(family).toEqual({ family: 'Microsoft YaHei', local: { 'zh-CN': '微软雅黑' }, mono: false, cjk: true, weights: [290, 400, 700], italic: false });
  });

  it('leaves out symbol fonts and names hidden from apps', async () => {
    const dir = fresh();
    const symbolEncoded = await readFontFile(put(dir, 'dings.ttf', ttf({ names: [{ id: 1, text: 'Dingbats', encoding: 0 }] })));
    const symbolPanose = await readFontFile(put(dir, 'pict.ttf', ttf({ names: [en(1, 'Pictures')], panose0: 5 })));
    expect(groupFaces([...symbolEncoded, ...symbolPanose])).toEqual([]);
    expect(await readFontFile(put(dir, 'hidden.ttf', ttf({ names: [en(1, '.SF NS')] })))).toEqual([]);
  });

  it('lists a variable font with an optical-size axis under each of its size names', async () => {
    const dir = fresh();
    const opsz = await readFontFile(
      put(
        dir,
        'segvar.ttf',
        ttf({
          names: [en(1, 'Segoe UI Variable'), en(256, 'Small Light'), en(257, 'Text'), en(258, 'Text Semibold'), en(259, 'Display Bold')],
          fvar: {
            axes: [
              { tag: 'opsz', min: 8, def: 10, max: 36 },
              { tag: 'wght', min: 300, def: 400, max: 700 },
            ],
            instances: [{ nameId: 256 }, { nameId: 257 }, { nameId: 258 }, { nameId: 259 }],
          },
        }),
      ),
    );
    expect(opsz[0]!.aliases).toEqual(['Segoe UI Variable Small', 'Segoe UI Variable Text', 'Segoe UI Variable Display']);
    const families = groupFaces(opsz);
    expect(families.map((f) => f.family)).toEqual(['Segoe UI Variable', 'Segoe UI Variable Display', 'Segoe UI Variable Small', 'Segoe UI Variable Text']);
    expect(families[3]).toMatchObject({ variable: [300, 700], weights: [300, 400, 500, 600, 700] });

    // Weight and width stay inside one family: no size names.
    const wght = await readFontFile(put(dir, 'code.ttf', ttf({ names: [en(1, 'Code Var'), en(256, 'Bold')], fvar: { axes: [{ tag: 'wght', min: 200, def: 400, max: 700 }, { tag: 'wdth', min: 75, def: 100, max: 100 }], instances: [{ nameId: 256 }] } })));
    expect(wght[0]!.aliases).toBeUndefined();
    expect(wght[0]!.variable).toEqual([200, 700]);
  });

  it('scans folders, skips what is not a font, and keeps the scan until a folder changes', async () => {
    const root = fresh();
    mkdirSync(join(root, 'nested', 'deeper'), { recursive: true });
    put(root, 'a.ttf', ttf({ names: [en(1, 'Alpha')] }));
    put(join(root, 'nested', 'deeper'), 'b.otf', ttf({ names: [en(1, 'Beta')], italic: true }));
    put(root, 'broken.ttf', Buffer.from('not a font at all'));
    put(root, 'readme.txt', Buffer.from('ignored'));
    const scan = await scanFonts([root, join(root, 'missing')]);
    expect(scan).toMatchObject({ files: 3, skipped: 1 });
    expect(scan.fonts.map((f) => f.family)).toEqual(['Alpha', 'Beta']);
    expect(scan.fonts[1]).toMatchObject({ italic: true, weights: [400] });

    const catalog = new FontCatalog(async () => [root], 'test');
    const first = await catalog.list();
    expect(first.fresh).toBe(true);
    expect((await catalog.list()).fresh).toBe(false);
    put(root, 'c.ttf', ttf({ names: [en(1, 'Gamma')] }));
    // Installing a font changes the folder's time; set it explicitly so the test does not race the clock.
    const later = new Date(Date.now() + 5000);
    utimesSync(root, later, later);
    const again = await catalog.list();
    expect(again.fresh).toBe(true);
    expect(again.result.fonts.map((f) => f.family)).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect((await catalog.list(true)).fresh).toBe(true);
  });

  it('knows where each system keeps its fonts', async () => {
    expect(await fontRoots('win32', { WINDIR: 'C:\\Windows', LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' }, 'C:\\Users\\u')).toEqual([
      join('C:\\Windows', 'Fonts'),
      join('C:\\Users\\u\\AppData\\Local', 'Microsoft', 'Windows', 'Fonts'),
    ]);
    const mac = await fontRoots('darwin', {}, '/Users/u');
    expect(mac.slice(0, 3)).toEqual(['/System/Library/Fonts', '/Library/Fonts', join('/Users/u', 'Library', 'Fonts')]);
    expect(await fontRoots('linux', {}, '/home/u')).toContain(join('/home/u', '.local', 'share', 'fonts'));
  });

  it('serves the list over GET /api/fonts', async () => {
    const root = fresh();
    put(root, 'a.ttf', ttf({ names: [en(1, 'Alpha')], mono: true }));
    const settings = new SettingsStore(fresh());
    await settings.load();
    const log = createLogger('error', 50, { ...console, log: () => {}, error: () => {} });
    const routes = createRoutes({ adapter: { mode: 'sidecar' }, settings, log, telemetry: {}, actions: {}, paths: { dataDir: null }, version: '9.9.9', startedAt: new Date().toISOString(), fonts: new FontCatalog(async () => [root], 'win32') } as unknown as RouteDeps);
    const res = (await routes.get('GET /api/fonts')!({ url: new URL('http://x/api/fonts'), method: 'GET', body: async () => ({}) } as never)) as { data: { fonts: { family: string; mono: boolean }[]; files: number; platform: string } };
    expect(res.data).toMatchObject({ files: 1, platform: 'win32', fonts: [{ family: 'Alpha', mono: true }] });
  });

  // This machine's own fonts, where they exist: the scanner must agree with what Windows ships.
  const winFonts = join(process.env.WINDIR ?? 'C:\\Windows', 'Fonts');
  it.skipIf(process.platform !== 'win32' || !existsSync(join(winFonts, 'segoeui.ttf')))('reads the fonts Windows ships', async () => {
    const { fonts } = await scanFonts([winFonts]);
    const by = (n: string) => fonts.find((f) => f.family === n);
    expect(by('Segoe UI')?.weights).toEqual(expect.arrayContaining([400, 600, 700]));
    expect(by('Consolas')).toMatchObject({ mono: true });
    if (existsSync(join(winFonts, 'msyh.ttc'))) expect(by('Microsoft YaHei')).toMatchObject({ cjk: true, local: { 'zh-CN': '微软雅黑' } });
    if (existsSync(join(winFonts, 'SegUIVar.ttf'))) expect(by('Segoe UI Variable Text')?.variable).toBeDefined();
    expect(by('Wingdings')).toBeUndefined();
  });
});
