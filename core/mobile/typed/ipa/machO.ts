/** Minimal Mach-O inspection for build hardening checks. Pure: works on bytes, no I/O. */

/** Mach-O and code-signature constants from Apple's <mach-o/loader.h> and codesign blob formats. */
const FAT_MAGIC = 0xcafebabe;
const FAT_MAGIC_64 = 0xcafebabf;
const MH_MAGIC = 0xfeedface;
const MH_MAGIC_64 = 0xfeedfacf;
const CPU_TYPE_ARM64 = 0x0100000c;
const MH_EXECUTE = 0x2;
const MH_PIE = 0x200000;
const MH_ALLOW_STACK_EXECUTION = 0x20000;
const LC_CODE_SIGNATURE = 0x1d;
const LC_ENCRYPTION_INFO = 0x21;
const LC_ENCRYPTION_INFO_64 = 0x2c;
const CSMAGIC_EMBEDDED_SIGNATURE = 0xfade0cc0;
const CSMAGIC_EMBEDDED_ENTITLEMENTS = 0xfade7171;
const CSSLOT_ENTITLEMENTS = 5;
const BLOB_HEADER_BYTES = 8;
const STACK_GUARD_SYMBOL = '___stack_chk_guard';

export interface MachOFacts {
  readonly isExecutable: boolean;
  readonly pie: boolean;
  readonly allowStackExecution: boolean;
  /** True when the App Store encryption marker is set (cryptid != 0): string checks are unreliable. */
  readonly encrypted: boolean;
  readonly stackGuardSymbol: boolean;
  /** XML entitlements embedded in the code signature, when present. */
  readonly entitlementsXml: Uint8Array | undefined;
}

export class MachOError extends Error {}

function u32be(view: DataView, offset: number): number {
  if (offset < 0 || offset + 4 > view.byteLength) throw new MachOError('Mach-O offset out of range');
  return view.getUint32(offset, false);
}

function u32le(view: DataView, offset: number): number {
  if (offset < 0 || offset + 4 > view.byteLength) throw new MachOError('Mach-O offset out of range');
  return view.getUint32(offset, true);
}

/** Choose the arm64 slice of a universal binary, or the first slice. */
function selectSlice(bytes: Uint8Array): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = u32be(view, 0);
  if (magic !== FAT_MAGIC && magic !== FAT_MAGIC_64) return bytes;
  const count = u32be(view, 4);
  const entryBytes = magic === FAT_MAGIC_64 ? 32 : 20;
  let chosen: Uint8Array | undefined;
  for (let index = 0; index < count; index += 1) {
    const base = 8 + index * entryBytes;
    const cpu = u32be(view, base);
    const offset = magic === FAT_MAGIC_64 ? Number(view.getBigUint64(base + 8, false)) : u32be(view, base + 8);
    const size = magic === FAT_MAGIC_64 ? Number(view.getBigUint64(base + 16, false)) : u32be(view, base + 12);
    if (offset + size > bytes.length) throw new MachOError('universal slice out of range');
    const slice = bytes.subarray(offset, offset + size);
    if (cpu === CPU_TYPE_ARM64) return slice;
    chosen ??= slice;
  }
  if (!chosen) throw new MachOError('universal binary has no slices');
  return chosen;
}

function entitlementsFromSignature(slice: Uint8Array, offset: number, size: number): Uint8Array | undefined {
  if (offset + size > slice.length) return undefined;
  const blob = slice.subarray(offset, offset + size);
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  if (blob.length < 12 || u32be(view, 0) !== CSMAGIC_EMBEDDED_SIGNATURE) return undefined;
  const count = u32be(view, 8);
  for (let index = 0; index < count; index += 1) {
    const entry = 12 + index * 8;
    if (entry + 8 > blob.length) return undefined;
    if (u32be(view, entry) !== CSSLOT_ENTITLEMENTS) continue;
    const start = u32be(view, entry + 4);
    if (start + BLOB_HEADER_BYTES > blob.length || u32be(view, start) !== CSMAGIC_EMBEDDED_ENTITLEMENTS) return undefined;
    const length = u32be(view, start + 4);
    if (start + length > blob.length || length < BLOB_HEADER_BYTES) return undefined;
    return blob.subarray(start + BLOB_HEADER_BYTES, start + length);
  }
  return undefined;
}

export function isMachO(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const be = view.getUint32(0, false);
  const le = view.getUint32(0, true);
  return be === FAT_MAGIC || be === FAT_MAGIC_64 || le === MH_MAGIC || le === MH_MAGIC_64;
}

export function inspectMachO(bytes: Uint8Array): MachOFacts {
  const slice = selectSlice(bytes);
  const view = new DataView(slice.buffer, slice.byteOffset, slice.byteLength);
  const magic = u32le(view, 0);
  if (magic !== MH_MAGIC && magic !== MH_MAGIC_64) throw new MachOError('not a Mach-O binary');
  const headerBytes = magic === MH_MAGIC_64 ? 32 : 28;
  const fileType = u32le(view, 12);
  const commandCount = u32le(view, 16);
  const flags = u32le(view, 24);
  let encrypted = false;
  let entitlementsXml: Uint8Array | undefined;
  let cursor = headerBytes;
  for (let index = 0; index < commandCount; index += 1) {
    const command = u32le(view, cursor);
    const size = u32le(view, cursor + 4);
    if (size < 8) throw new MachOError('invalid load command size');
    if (command === LC_ENCRYPTION_INFO || command === LC_ENCRYPTION_INFO_64) encrypted = u32le(view, cursor + 16) !== 0;
    if (command === LC_CODE_SIGNATURE) entitlementsXml = entitlementsFromSignature(slice, u32le(view, cursor + 8), u32le(view, cursor + 12));
    cursor += size;
  }
  return {
    isExecutable: fileType === MH_EXECUTE,
    pie: (flags & MH_PIE) !== 0,
    allowStackExecution: (flags & MH_ALLOW_STACK_EXECUTION) !== 0,
    encrypted,
    stackGuardSymbol: Buffer.from(slice.buffer, slice.byteOffset, slice.byteLength).includes(STACK_GUARD_SYMBOL),
    entitlementsXml,
  };
}
