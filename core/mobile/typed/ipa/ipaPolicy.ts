/** Named limits for reading an IPA. They bound memory and time on untrusted archives. */

export interface IpaScanLimits {
  /** Largest IPA file accepted, in bytes. */
  readonly maxArchiveBytes: number;
  /** Most entries read from the ZIP central directory. */
  readonly maxEntries: number;
  /** Largest single entry inflated for inspection, in bytes. Larger entries are listed but not read. */
  readonly maxEntryBytes: number;
  /** Total bytes inflated during one scan; reading stops when exceeded. */
  readonly maxTotalInflatedBytes: number;
  /** Most example values quoted in one finding's evidence. */
  readonly maxEvidenceSamples: number;
  /** Deepest nesting accepted in a property list. */
  readonly maxPlistDepth: number;
}

const MIB = 1024 * 1024;

export const DEFAULT_IPA_SCAN_LIMITS: IpaScanLimits = Object.freeze({
  maxArchiveBytes: 2048 * MIB,
  maxEntries: 200_000,
  maxEntryBytes: 256 * MIB,
  maxTotalInflatedBytes: 1024 * MIB,
  maxEvidenceSamples: 3,
  maxPlistDepth: 64,
});
