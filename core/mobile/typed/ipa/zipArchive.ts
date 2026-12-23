import { inflateRawSync } from 'node:zlib';

/** Read-only ZIP access for IPA files. Entries are inflated in memory on demand; nothing is written to disk. */

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const EOCD_MIN_BYTES = 22;
const EOCD_MAX_COMMENT_BYTES = 0xffff;
const CENTRAL_HEADER_BYTES = 46;
const LOCAL_HEADER_BYTES = 30;
const ZIP64_MARKER = 0xffffffff;
const METHOD_STORED = 0;
const METHOD_DEFLATE = 8;
const FLAG_ENCRYPTED = 0x1;
const FLAG_UTF8 = 0x800;

export interface ZipEntry {
  readonly name: string;
  readonly compressedSize: number;
  readonly size: number;
  readonly method: number;
  readonly encrypted: boolean;
  readonly localHeaderOffset: number;
}

export interface ZipLimits {
  readonly maxEntries: number;
  readonly maxEntryBytes: number;
  readonly maxTotalInflatedBytes: number;
}

export class ZipError extends Error {}

export interface ZipArchive {
  readonly entries: readonly ZipEntry[];
  /** Inflate one entry, or return undefined when it is too large or the scan budget is spent. */
  read(entry: ZipEntry): Uint8Array | undefined;
}

export function openZip(bytes: Uint8Array, limits: ZipLimits): ZipArchive {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const searchStart = Math.max(0, bytes.length - EOCD_MIN_BYTES - EOCD_MAX_COMMENT_BYTES);
  let eocd = -1;
  for (let offset = bytes.length - EOCD_MIN_BYTES; offset >= searchStart; offset -= 1) {
    if (view.getUint32(offset, true) === EOCD_SIGNATURE) { eocd = offset; break; }
  }
  if (eocd < 0) throw new ZipError('not a ZIP archive (IPA files are ZIP archives)');
  const count = view.getUint16(eocd + 10, true);
  const directorySize = view.getUint32(eocd + 12, true);
  const directoryOffset = view.getUint32(eocd + 16, true);
  if (count === 0xffff || directoryOffset === ZIP64_MARKER) throw new ZipError('ZIP64 archives are not supported');
  if (count > limits.maxEntries) throw new ZipError(`archive has more than ${limits.maxEntries} entries`);
  if (directoryOffset + directorySize > bytes.length) throw new ZipError('ZIP central directory out of range');

  const entries: ZipEntry[] = [];
  let cursor = directoryOffset;
  for (let index = 0; index < count; index += 1) {
    if (cursor + CENTRAL_HEADER_BYTES > bytes.length || view.getUint32(cursor, true) !== CENTRAL_SIGNATURE) throw new ZipError('ZIP central directory is corrupt');
    const flags = view.getUint16(cursor + 8, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const nameBytes = bytes.subarray(cursor + CENTRAL_HEADER_BYTES, cursor + CENTRAL_HEADER_BYTES + nameLength);
    entries.push({
      name: Buffer.from(nameBytes).toString((flags & FLAG_UTF8) !== 0 ? 'utf8' : 'latin1'),
      method: view.getUint16(cursor + 10, true),
      compressedSize: view.getUint32(cursor + 20, true),
      size: view.getUint32(cursor + 24, true),
      encrypted: (flags & FLAG_ENCRYPTED) !== 0,
      localHeaderOffset: view.getUint32(cursor + 42, true),
    });
    cursor += CENTRAL_HEADER_BYTES + nameLength + extraLength + commentLength;
  }

  let inflatedTotal = 0;
  function read(entry: ZipEntry): Uint8Array | undefined {
    if (entry.encrypted || entry.size > limits.maxEntryBytes) return undefined;
    if (inflatedTotal + entry.size > limits.maxTotalInflatedBytes) return undefined;
    const local = entry.localHeaderOffset;
    if (local + LOCAL_HEADER_BYTES > bytes.length || view.getUint32(local, true) !== LOCAL_SIGNATURE) throw new ZipError(`local header missing for ${entry.name}`);
    const start = local + LOCAL_HEADER_BYTES + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    if (start + entry.compressedSize > bytes.length) throw new ZipError(`entry data out of range for ${entry.name}`);
    const data = bytes.subarray(start, start + entry.compressedSize);
    let output: Uint8Array;
    if (entry.method === METHOD_STORED) output = data;
    else if (entry.method === METHOD_DEFLATE) {
      try { output = inflateRawSync(data, { maxOutputLength: Math.max(1, entry.size) }); } catch {
        throw new ZipError(`entry ${entry.name} does not inflate to its declared size`);
      }
    } else return undefined;
    if (output.length !== entry.size) throw new ZipError(`size mismatch for ${entry.name}`);
    inflatedTotal += output.length;
    return output;
  }

  return { entries, read };
}
