/** Property-list decoding (XML and binary "bplist00"). Pure: works on bytes, no I/O. */

export type PlistValue = string | number | boolean | Uint8Array | PlistArray | PlistDict;
export type PlistArray = readonly PlistValue[];
export interface PlistDict { readonly [key: string]: PlistValue }

export class PlistError extends Error {}

const BINARY_MAGIC = 'bplist00';
const BINARY_TRAILER_BYTES = 32;
const XML_ENTITIES: Readonly<Record<string, string>> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

export function isPlistDict(value: PlistValue | undefined): value is PlistDict {
  return typeof value === 'object' && value !== null && !(value instanceof Uint8Array) && !Array.isArray(value);
}

export function parsePlist(bytes: Uint8Array, maxDepth: number): PlistValue {
  const head = Buffer.from(bytes.subarray(0, BINARY_MAGIC.length)).toString('latin1');
  if (head === BINARY_MAGIC) return parseBinaryPlist(bytes, maxDepth);
  return parseXmlPlist(Buffer.from(bytes).toString('utf8'), maxDepth);
}

/** Find the first "<?xml … </plist>" document embedded in other bytes (provisioning profiles, signatures). */
export function extractEmbeddedXmlPlist(bytes: Uint8Array): Uint8Array | undefined {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const start = buffer.indexOf('<?xml');
  if (start < 0) return undefined;
  const endTag = '</plist>';
  const end = buffer.indexOf(endTag, start);
  if (end < 0) return undefined;
  return bytes.subarray(start, end + endTag.length);
}

// ---------- XML ----------

interface XmlToken { readonly kind: 'open' | 'close' | 'empty' | 'text'; readonly value: string }

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (whole, name: string) => {
    if (name.startsWith('#x')) return String.fromCodePoint(Number.parseInt(name.slice(2), 16));
    if (name.startsWith('#')) return String.fromCodePoint(Number.parseInt(name.slice(1), 10));
    return XML_ENTITIES[name] ?? whole;
  });
}

/** Markup that carries no plist data: processing instructions, comments and the DOCTYPE, with their terminators. */
const SKIPPED_MARKUP: readonly (readonly [start: string, end: string])[] = [['<?', '?>'], ['<!--', '-->'], ['<!', '>']];
const ELEMENT_TAG = /^<(\/?)([A-Za-z]+)[^>]*?(\/?)>$/;

/** Scan left to right so skipped markup is consumed whole, never partially removed. */
function tokenizeXml(source: string): XmlToken[] {
  const tokens: XmlToken[] = [];
  let position = 0;
  while (position < source.length) {
    const open = source.indexOf('<', position);
    const textEnd = open < 0 ? source.length : open;
    if (textEnd > position) tokens.push({ kind: 'text', value: decodeEntities(source.slice(position, textEnd)) });
    if (open < 0) break;
    const skipped = SKIPPED_MARKUP.find(([start]) => source.startsWith(start, open));
    if (skipped) {
      const close = source.indexOf(skipped[1], open + skipped[0].length);
      if (close < 0) throw new PlistError('unterminated XML markup');
      position = close + skipped[1].length;
      continue;
    }
    const close = source.indexOf('>', open);
    if (close < 0) throw new PlistError('unterminated XML tag');
    const match = ELEMENT_TAG.exec(source.slice(open, close + 1));
    if (!match) throw new PlistError('invalid XML tag');
    const [, slash, name, selfClosing] = match;
    tokens.push({ kind: slash ? 'close' : selfClosing ? 'empty' : 'open', value: name ?? '' });
    position = close + 1;
  }
  return tokens;
}

function parseXmlPlist(source: string, maxDepth: number): PlistValue {
  const tokens = tokenizeXml(source).filter((token) => token.kind !== 'text' || token.value.trim() !== '');
  let position = 0;
  const next = (): XmlToken => {
    const token = tokens[position++];
    if (!token) throw new PlistError('XML plist ended early');
    return token;
  };
  const textUntil = (tag: string): string => {
    let text = '';
    for (;;) {
      const token = next();
      if (token.kind === 'close' && token.value === tag) return text;
      if (token.kind !== 'text') throw new PlistError(`unexpected <${token.value}> inside <${tag}>`);
      text += token.value;
    }
  };
  const value = (depth: number): PlistValue => {
    if (depth > maxDepth) throw new PlistError('plist nesting is too deep');
    const token = next();
    if (token.kind === 'empty') {
      if (token.value === 'true') return true;
      if (token.value === 'false') return false;
      if (token.value === 'dict') return {};
      if (token.value === 'array') return [];
      if (token.value === 'string') return '';
      throw new PlistError(`unsupported <${token.value}/>`);
    }
    if (token.kind !== 'open') throw new PlistError('expected a plist value');
    switch (token.value) {
      case 'string': case 'date': return textUntil(token.value);
      case 'integer': case 'real': {
        const parsed = Number(textUntil(token.value).trim());
        if (!Number.isFinite(parsed)) throw new PlistError('invalid number');
        return parsed;
      }
      case 'data': return new Uint8Array(Buffer.from(textUntil('data').replace(/\s+/g, ''), 'base64'));
      case 'array': {
        const items: PlistValue[] = [];
        while (tokens[position]?.kind !== 'close') items.push(value(depth + 1));
        next();
        return items;
      }
      case 'dict': {
        const dict: Record<string, PlistValue> = Object.create(null) as Record<string, PlistValue>;
        while (tokens[position]?.kind !== 'close') {
          const keyToken = next();
          if (keyToken.kind === 'empty' && keyToken.value === 'key') { dict[''] = value(depth + 1); continue; }
          if (keyToken.kind !== 'open' || keyToken.value !== 'key') throw new PlistError('expected <key> in <dict>');
          const key = textUntil('key');
          dict[key] = value(depth + 1);
        }
        next();
        return dict;
      }
      default: throw new PlistError(`unsupported <${token.value}>`);
    }
  };
  while (tokens[position] && !(tokens[position]?.kind === 'open' && tokens[position]?.value === 'plist')) position += 1;
  if (!tokens[position]) throw new PlistError('no <plist> element');
  position += 1;
  return value(0);
}

// ---------- binary ----------

function readUInt(bytes: Uint8Array, offset: number, size: number): number {
  if (size < 1 || size > 8 || offset < 0 || offset + size > bytes.length) throw new PlistError('binary plist offset out of range');
  let result = 0;
  for (let index = 0; index < size; index += 1) result = result * 256 + (bytes[offset + index] ?? 0);
  if (!Number.isSafeInteger(result)) throw new PlistError('binary plist integer too large');
  return result;
}

function parseBinaryPlist(bytes: Uint8Array, maxDepth: number): PlistValue {
  if (bytes.length < BINARY_MAGIC.length + BINARY_TRAILER_BYTES) throw new PlistError('binary plist too short');
  const trailer = bytes.length - BINARY_TRAILER_BYTES;
  const offsetSize = bytes[trailer + 6] ?? 0;
  const refSize = bytes[trailer + 7] ?? 0;
  const objectCount = readUInt(bytes, trailer + 8, 8);
  const topObject = readUInt(bytes, trailer + 16, 8);
  const tableOffset = readUInt(bytes, trailer + 24, 8);
  if (tableOffset + objectCount * offsetSize > trailer) throw new PlistError('binary plist offset table out of range');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const active = new Set<number>();

  const objectOffset = (ref: number): number => {
    if (ref >= objectCount) throw new PlistError('binary plist reference out of range');
    return readUInt(bytes, tableOffset + ref * offsetSize, offsetSize);
  };
  const lengthAt = (offset: number, nibble: number): [length: number, start: number] => {
    if (nibble !== 0xf) return [nibble, offset + 1];
    const marker = bytes[offset + 1] ?? 0;
    if (marker >> 4 !== 0x1) throw new PlistError('binary plist length marker invalid');
    const size = 1 << (marker & 0xf);
    return [readUInt(bytes, offset + 2, size), offset + 2 + size];
  };
  const read = (ref: number, depth: number): PlistValue => {
    if (depth > maxDepth) throw new PlistError('plist nesting is too deep');
    if (active.has(ref)) throw new PlistError('binary plist contains a cycle');
    const offset = objectOffset(ref);
    const marker = bytes[offset];
    if (marker === undefined) throw new PlistError('binary plist object out of range');
    const type = marker >> 4;
    const info = marker & 0xf;
    switch (type) {
      case 0x0:
        if (marker === 0x08) return false;
        if (marker === 0x09) return true;
        return '';
      case 0x1: {
        const size = 1 << info;
        if (size === 8) return Number(view.getBigInt64(offset + 1));
        return readUInt(bytes, offset + 1, size);
      }
      case 0x2: return info === 2 ? view.getFloat32(offset + 1) : view.getFloat64(offset + 1);
      case 0x3: return new Date(Date.UTC(2001, 0, 1) + view.getFloat64(offset + 1) * 1000).toISOString();
      case 0x4: { const [length, start] = lengthAt(offset, info); return bytes.slice(start, start + length); }
      case 0x5: { const [length, start] = lengthAt(offset, info); return Buffer.from(bytes.subarray(start, start + length)).toString('latin1'); }
      case 0x6: {
        const [length, start] = lengthAt(offset, info);
        const units = Buffer.from(bytes.subarray(start, start + length * 2));
        units.swap16();
        return units.toString('utf16le');
      }
      case 0x8: return readUInt(bytes, offset + 1, info + 1);
      case 0xa: case 0xd: {
        const [count, start] = lengthAt(offset, info);
        active.add(ref);
        try {
          if (type === 0xa) {
            const items: PlistValue[] = [];
            for (let index = 0; index < count; index += 1) items.push(read(readUInt(bytes, start + index * refSize, refSize), depth + 1));
            return items;
          }
          const dict: Record<string, PlistValue> = Object.create(null) as Record<string, PlistValue>;
          for (let index = 0; index < count; index += 1) {
            const key = read(readUInt(bytes, start + index * refSize, refSize), depth + 1);
            dict[String(key)] = read(readUInt(bytes, start + (count + index) * refSize, refSize), depth + 1);
          }
          return dict;
        } finally { active.delete(ref); }
      }
      default: throw new PlistError(`unsupported binary plist object 0x${marker.toString(16)}`);
    }
  };
  return read(topObject, 0);
}
