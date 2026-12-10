import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { previewLocalFile } from '../src/core/file-preview';
import { isLocalAbsolutePath, isNetworkOrDevicePath } from '../src/platform/local-path';

describe('paths to other computers and devices', () => {
  it('knows UNC shares and the Windows device namespaces, however the slashes are mixed', () => {
    for (const p of [
      '\\\\host\\share\\x.csv',
      '//host/share/x.csv',
      '\\/host/share/x.csv',
      '/\\host\\share\\x.csv',
      '\\\\?\\UNC\\host\\share\\x.csv',
      '\\\\?\\C:\\data\\x.csv',
      '\\\\.\\pipe\\x',
      '\\\\.\\PhysicalDrive0',
      '  \\\\host\\share\\x.csv',
      '\\??\\C:\\x.csv',
    ]) {
      expect(isNetworkOrDevicePath(p), p).toBe(true);
      expect(isLocalAbsolutePath(p), p).toBe(false);
    }
  });

  it('leaves files on this computer alone', () => {
    for (const p of ['C:\\data\\x.csv', 'D:/data/x.csv', '/home/u/x.csv', '/Users/u/x.csv', 'x.csv', '.\\x.csv']) {
      expect(isNetworkOrDevicePath(p), p).toBe(false);
    }
    expect(isLocalAbsolutePath(join(tmpdir(), 'x.csv'))).toBe(true);
    expect(isLocalAbsolutePath('x.csv')).toBe(false);
    expect(isLocalAbsolutePath('')).toBe(false);
    expect(isLocalAbsolutePath(`${join(tmpdir(), 'x')}\0.csv`)).toBe(false);
  });
});

describe('file preview', () => {
  it('never opens a file on a network share or a device', async () => {
    for (const p of ['\\\\attacker.example\\share\\x.csv', '//attacker.example/share/x.csv', '\\\\?\\UNC\\attacker.example\\share\\x.csv', '\\\\.\\pipe\\x.csv']) {
      await expect(previewLocalFile(p), p).rejects.toThrow(/network shares and devices/);
    }
  });

  it('wants an absolute path', async () => {
    await expect(previewLocalFile('relative/x.csv')).rejects.toThrow(/absolute/);
  });

  it('still previews a local file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-preview-path-'));
    const file = join(dir, 'x.csv');
    writeFileSync(file, 'a,b\n1,2\n');
    const res = await previewLocalFile(file);
    expect(res.kind).toBe('table');
  });
});
