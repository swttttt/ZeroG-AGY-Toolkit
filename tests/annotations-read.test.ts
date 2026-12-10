import * as fs from 'node:fs/promises';
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>();
  return { ...real, readFile: vi.fn(real.readFile) };
});

const { readAnnotations } = await import('../src/host/annotations');

const id = (i: number) => `${i.toString(16).padStart(8, '0')}-1111-4111-8111-111111111111`;
const readFile = vi.mocked(fs.readFile);

function appWith(count: number): string {
  const app = mkdtempSync(join(tmpdir(), 'zerog-annotations-'));
  mkdirSync(join(app, 'annotations'));
  const old = new Date(Date.now() - 60_000);
  for (let i = 0; i < count; i++) {
    const file = join(app, 'annotations', `${id(i)}.pbtxt`);
    writeFileSync(file, `title: "chat ${i}"\nstarred: ${i % 2 === 0}\ntags: "t${i}"\n`);
    utimesSync(file, old, old);
  }
  return app;
}

afterEach(() => readFile.mockClear());

describe('reading annotations', () => {
  it('opens a few files at a time, however many conversations there are', async () => {
    const app = appWith(300);
    let open = 0;
    let most = 0;
    const real = (await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')).readFile;
    readFile.mockImplementation((async (...args: Parameters<typeof real>) => {
      most = Math.max(most, ++open);
      try {
        return await real(...args);
      } finally {
        open--;
      }
    }) as typeof real);
    const ids = Array.from({ length: 300 }, (_, i) => id(i));
    const found = await readAnnotations(app, ids);
    expect(found.size).toBe(300);
    expect(found.get(id(4))).toMatchObject({ title: 'chat 4', starred: true, nativeTags: ['t4'] });
    expect(most).toBeLessThanOrEqual(16);
    readFile.mockImplementation(real);
  });

  it('does not read a file again while it is unchanged', async () => {
    const app = appWith(3);
    const ids = [id(0), id(1), id(2)];
    await readAnnotations(app, ids);
    readFile.mockClear();
    const again = await readAnnotations(app, ids);
    expect(readFile).not.toHaveBeenCalled();
    expect(again.get(id(1))?.title).toBe('chat 1');
    // A caller changing what it got does not change what the next one gets.
    again.get(id(1))!.nativeTags.push('mine');
    expect((await readAnnotations(app, ids)).get(id(1))?.nativeTags).toEqual(['t1']);

    const file = join(app, 'annotations', `${id(1)}.pbtxt`);
    writeFileSync(file, 'title: "renamed"\npinned: true\n');
    const changed = await readAnnotations(app, ids);
    expect(changed.get(id(1))).toMatchObject({ title: 'renamed', pinned: true });
  });

  it('reads a file changed a moment ago every time, so a second change in the same instant is seen', async () => {
    const app = appWith(0);
    const file = join(app, 'annotations', `${id(7)}.pbtxt`);
    writeFileSync(file, 'starred: false\n');
    await readAnnotations(app, [id(7)]);
    writeFileSync(file, 'starred: true\n');
    expect((await readAnnotations(app, [id(7)])).get(id(7))?.starred).toBe(true);
  });

  it('skips missing files and ids that are not conversation ids', async () => {
    const app = appWith(1);
    const found = await readAnnotations(app, [id(0), id(9), '../../etc/passwd']);
    expect([...found.keys()]).toEqual([id(0)]);
  });
});
