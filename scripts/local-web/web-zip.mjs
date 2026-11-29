import { LIMITS, safePath } from '../resource-protocol.mjs';

const crcTable = Array.from({ length: 256 }, (_, n) => { for (let bit = 0; bit < 8; bit++) n = (n & 1) ? (0xedb88320 ^ (n >>> 1)) : (n >>> 1); return n >>> 0; });
export function crc32(data) { let crc = 0xffffffff; for (const b of data) crc = crcTable[(crc ^ b) & 255] ^ (crc >>> 8); return (crc ^ 0xffffffff) >>> 0; }

// Stored ZIP: deterministic bytes, no compression bombs, no external ZIP runtime.
export function createZip(entries) {
  if (!entries.length || entries.length > LIMITS.files) throw new Error('File count');
  const locals = [], centrals = []; const seen = new Set(); let offset = 0;
  for (const { path, data } of [...entries].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)) {
    safePath(path); const key = path.toLowerCase();
    if (seen.has(key) || [...seen].some(p => key.startsWith(p + '/') || p.startsWith(key + '/'))) throw new Error('Conflicting ZIP path'); seen.add(key);
    if (data.length > LIMITS.file) throw new Error('File limit');
    const name = Buffer.from(path); const local = Buffer.alloc(30); const central = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x800, 6); local.writeUInt16LE(0x21, 12);
    local.writeUInt32LE(crc32(data), 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
    central.writeUInt32LE(0x02014b50); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x800, 8); central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(crc32(data), 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(name.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, name, data); centrals.push(central, name); offset += 30 + name.length + data.length;
  }
  const directory = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  const archive = Buffer.concat([...locals, directory, end]); if (archive.length > LIMITS.archive) throw new Error('Archive limit'); return archive;
}
export function readStoredZip(archive) {
  if (archive.length > LIMITS.archive || archive.length < 22) throw new Error('Archive limit');
  const entries = []; let at = 0;
  while (at + 4 <= archive.length && archive.readUInt32LE(at) === 0x04034b50) {
    if (at + 30 > archive.length) throw new Error('Truncated ZIP');
    const size = archive.readUInt32LE(at + 18), nameBytes = archive.readUInt16LE(at + 26), extraBytes = archive.readUInt16LE(at + 28);
    if (archive.readUInt16LE(at + 6) !== 0x800 || archive.readUInt16LE(at + 8) !== 0 || size !== archive.readUInt32LE(at + 22) || extraBytes !== 0) throw new Error('Unsupported ZIP');
    const path = new TextDecoder('utf-8', { fatal: true }).decode(archive.subarray(at + 30, at + 30 + nameBytes)); safePath(path);
    const start = at + 30 + nameBytes, end = start + size; if (end > archive.length) throw new Error('Truncated ZIP');
    const data = archive.subarray(start, end); if (crc32(data) !== archive.readUInt32LE(at + 14)) throw new Error('ZIP CRC');
    entries.push({ path, data }); at = end;
  }
  // Rebuilding also validates central directory, EOCD, flags and duplicate paths.
  if (!createZip(entries).equals(archive)) throw new Error('ZIP structure mismatch');
  return entries;
}
