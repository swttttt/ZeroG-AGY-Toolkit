// A small, strict ZIP reader (and the matching writer used by the release
// script and tests). Only what ZeroG's own packages use is accepted: stored or
// deflated files, UTF-8 names, no encryption, no ZIP64, no links. Every name is
// checked before anything is written, so a crafted archive cannot reach outside
// the folder it is unpacked into ("zip slip"), and sizes are capped so it
// cannot fill the disk ("zip bomb").
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

export interface ZipEntry {
  /** Forward-slash path inside the archive, already validated. */
  name: string;
  dir: boolean;
  size: number;
  compressedSize: number;
  /** Unix permission bits when the archive recorded them. */
  mode?: number;
  /** Decompresses and CRC-checks the data on demand. */
  read(): Buffer;
}

export interface ZipLimits {
  maxEntries: number;
  maxEntryBytes: number;
  maxTotalBytes: number;
  /** Largest uncompressed : compressed ratio accepted for one entry. */
  maxRatio: number;
}

export const DEFAULT_ZIP_LIMITS: ZipLimits = {
  maxEntries: 5000,
  maxEntryBytes: 64 * 1024 * 1024,
  maxTotalBytes: 256 * 1024 * 1024,
  maxRatio: 200,
};

export class ZipError extends Error {
  readonly code = 'bad_package';
}

const S_IFMT = 0o170000;
const S_IFLNK = 0o120000;
const S_IFDIR = 0o040000;

/**
 * Windows device names: a file called "nul", "COM1.txt" or "aux .js" opens the device instead,
 * whatever the extension. Windows ignores spaces before the dot, so those count too.
 */
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\..*)?$/i;

/**
 * True for a relative path that stays inside its folder on every platform:
 * no absolute paths, drive letters, backslashes, "." or ".." parts, or names
 * Windows cannot hold (reserved characters, a trailing dot or space, device names).
 */
export function isSafeEntryName(name: string): boolean {
  if (!name || name.length > 400 || name.includes('\\') || name.includes('\0')) return false;
  if (name.startsWith('/') || /^[a-zA-Z]:/.test(name)) return false;
  const parts = name.replace(/\/$/, '').split('/');
  return parts.every((p) => p !== '' && p !== '.' && p !== '..' && !/[<>:"|?*\x00-\x1f]/.test(p) && !/[. ]$/.test(p) && !WINDOWS_DEVICE.test(p));
}

/**
 * Two names that land on the same file where it matters: Windows and macOS compare names without
 * case, and macOS also treats the composed and decomposed spelling of "é" as one name.
 */
const sameFileKey = (name: string): string => name.normalize('NFC').toLowerCase();

export function readZip(buf: Buffer, limits: ZipLimits = DEFAULT_ZIP_LIMITS): ZipEntry[] {
  const eocdSig = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
  // The end record sits in the last 22 bytes plus an optional comment of up to 64 KiB.
  const eocd = buf.lastIndexOf(eocdSig, buf.length - 22);
  if (eocd < 0 || eocd < buf.length - 22 - 0xffff) throw new ZipError('not a zip archive');
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdOffset === 0xffffffff) throw new ZipError('ZIP64 archives are not supported');
  if (count > limits.maxEntries) throw new ZipError(`too many entries (${count})`);
  if (cdOffset + cdSize > eocd) throw new ZipError('central directory out of bounds');

  const entries: ZipEntry[] = [];
  const seen = new Set<string>();
  let total = 0;
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new ZipError('bad central directory');
    const madeBy = buf.readUInt16LE(p + 4) >> 8;
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const compressedSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const external = buf.readUInt32LE(p + 38);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;

    if (flags & 0x1) throw new ZipError(`${name}: encrypted entries are not supported`);
    if (!isSafeEntryName(name)) throw new ZipError(`unsafe path in archive: ${JSON.stringify(name)}`);
    const key = sameFileKey(name);
    if (seen.has(key)) throw new ZipError(`duplicate entry: ${name}`);
    seen.add(key);
    const unixMode = madeBy === 3 ? external >>> 16 : 0;
    if (unixMode && (unixMode & S_IFMT) === S_IFLNK) throw new ZipError(`${name}: links are not allowed`);
    const dir = name.endsWith('/') || (unixMode & S_IFMT) === S_IFDIR;
    if (!dir && method !== 0 && method !== 8) throw new ZipError(`${name}: unsupported compression method ${method}`);
    if (size > limits.maxEntryBytes) throw new ZipError(`${name}: entry too large`);
    if (method === 8 && compressedSize > 0 && size / compressedSize > limits.maxRatio) throw new ZipError(`${name}: suspicious compression ratio`);
    total += size;
    if (total > limits.maxTotalBytes) throw new ZipError('archive expands beyond the size limit');
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) throw new ZipError(`${name}: bad local header`);
    const dataStart = localOffset + 30 + buf.readUInt16LE(localOffset + 26) + buf.readUInt16LE(localOffset + 28);
    if (dataStart + compressedSize > buf.length) throw new ZipError(`${name}: data out of bounds`);

    entries.push({
      name: name.replace(/\/$/, ''),
      dir,
      size,
      compressedSize,
      ...(unixMode ? { mode: unixMode & 0o777 } : {}),
      read() {
        if (dir) return Buffer.alloc(0);
        const raw = buf.subarray(dataStart, dataStart + compressedSize);
        let data: Buffer;
        try {
          data = method === 0 ? Buffer.from(raw) : inflateRawSync(raw, { maxOutputLength: limits.maxEntryBytes });
        } catch (error) {
          throw new ZipError(`${name}: ${(error as Error).message}`);
        }
        if (data.length !== size) throw new ZipError(`${name}: size mismatch`);
        if (crc32(data) !== crc) throw new ZipError(`${name}: checksum mismatch`);
        return data;
      },
    });
  }
  return entries;
}

export interface ZipInput {
  path: string;
  data: Buffer;
  /** Marks a file executable (0755) for macOS and Linux. */
  exec?: boolean;
}

function dosTime(date: Date): { time: number; date: number } {
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((Math.max(1980, date.getFullYear()) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

/** Deflated entries, UTF-8 names, Unix modes: unpacks with every standard tool. */
export function writeZip(files: readonly ZipInput[], stamp = new Date()): Buffer {
  const { time, date } = dosTime(stamp);
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    if (!isSafeEntryName(f.path)) throw new ZipError(`unsafe path: ${f.path}`);
    const nameBuf = Buffer.from(f.path, 'utf8');
    const packed = deflateRawSync(f.data, { level: 9 });
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, packed);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE((3 << 8) | 20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(8, 10);
    c.writeUInt16LE(time, 12);
    c.writeUInt16LE(date, 14);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(packed.length, 20);
    c.writeUInt32LE(f.data.length, 24);
    c.writeUInt16LE(nameBuf.length, 28);
    c.writeUInt32LE((((f.exec ? 0o755 : 0o644) | 0o100000) << 16) >>> 0, 38);
    c.writeUInt32LE(offset, 42);
    central.push(c, nameBuf);
    offset += local.length + nameBuf.length + packed.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
