import type { Finding, SeveritySummary } from '../../../security/typed/owasp';
import { summarizeFindings } from '../../../security/typed/owasp';
import type { IpaScanLimits } from './ipaPolicy';
import { evaluateIpa, type IpaFacts, type IpaText, type TextScope } from './ipaRules';
import { inspectMachO, isMachO, MachOError, type MachOFacts } from './machO';
import { extractEmbeddedXmlPlist, isPlistDict, parsePlist, PlistError, type PlistDict } from './plist';
import type { ZipArchive, ZipEntry } from './zipArchive';

/** Application service: read facts from an opened IPA archive and evaluate the rules. */

const APP_INFO_PLIST = /^Payload\/[^/]+\.app\/Info\.plist$/;
const TEXT_EXTENSIONS = /\.(?:plist|json|js|html?|xml|strings|txt|cfg|conf|config|ya?ml|properties|env|pem|key)$|(?:^|\/)\.env(?:\.[A-Za-z0-9_-]+)?$/i;
const FRAMEWORK_BINARY = /\/Frameworks\/([^/]+)\.framework\/\1$|\.dylib$/;
const EXTENSION_BINARY = /\/PlugIns\/([^/]+)\.appex\/\1$/;

export class IpaFormatError extends Error {}

export interface IpaAppInfo {
  readonly bundleId: string;
  readonly name: string;
  readonly version: string;
  readonly build: string;
  readonly minimumOS: string;
  readonly executable: string;
}

export interface IpaScanResult {
  readonly app: IpaAppInfo;
  readonly entitlementsSource: 'signature' | 'provisioning' | 'none';
  readonly filesInArchive: number;
  readonly filesInspected: number;
  /** Entries that were too large or past the inflate budget, so their contents were not inspected. */
  readonly filesSkipped: number;
  readonly summary: SeveritySummary;
  readonly findings: readonly Finding[];
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function scanIpaArchive(archive: ZipArchive, limits: IpaScanLimits): IpaScanResult {
  const files = archive.entries.filter((entry) => !entry.name.endsWith('/'));
  const infoEntry = files.find((entry) => APP_INFO_PLIST.test(entry.name));
  if (!infoEntry) throw new IpaFormatError('Payload/<App>.app/Info.plist が見つかりません。IPA ではない可能性があります。');
  const appPath = infoEntry.name.slice(0, -'/Info.plist'.length);
  const byName = new Map(files.map((entry) => [entry.name, entry] as const));
  let inspected = 0;
  let skipped = 0;
  const read = (entry: ZipEntry | undefined): Uint8Array | undefined => {
    if (!entry) return undefined;
    const bytes = archive.read(entry);
    if (bytes) inspected += 1; else skipped += 1;
    return bytes;
  };
  const plistDict = (bytes: Uint8Array | undefined): PlistDict | undefined => {
    if (!bytes) return undefined;
    try {
      const value = parsePlist(bytes, limits.maxPlistDepth);
      return isPlistDict(value) ? value : undefined;
    } catch (error) {
      if (error instanceof PlistError) return undefined;
      throw error;
    }
  };

  const infoPlist = plistDict(read(infoEntry));
  if (!infoPlist) throw new IpaFormatError('Info.plist を読み取れませんでした。');
  const executable = text(infoPlist.CFBundleExecutable);
  const binaryPath = `${appPath}/${executable}`;
  const binaryBytes = executable ? read(byName.get(binaryPath)) : undefined;
  let binary: MachOFacts | undefined;
  if (binaryBytes && isMachO(binaryBytes)) {
    try { binary = inspectMachO(binaryBytes); } catch (error) { if (!(error instanceof MachOError)) throw error; }
  }

  let entitlements = binary?.entitlementsXml ? plistDict(binary.entitlementsXml) : undefined;
  let entitlementsSource: IpaScanResult['entitlementsSource'] = entitlements ? 'signature' : 'none';
  let entitlementsPath = `${binaryPath} (code signature)`;
  if (!entitlements) {
    const profilePath = `${appPath}/embedded.mobileprovision`;
    const embedded = read(byName.get(profilePath));
    const profile = plistDict(embedded ? extractEmbeddedXmlPlist(embedded) : undefined);
    const fromProfile = profile?.Entitlements;
    if (isPlistDict(fromProfile)) { entitlements = fromProfile; entitlementsSource = 'provisioning'; entitlementsPath = profilePath; }
  }

  const texts: IpaText[] = [];
  const addText = (path: string, scope: TextScope, bytes: Uint8Array | undefined) => {
    if (bytes) texts.push({ path, scope, content: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('latin1') });
  };
  if (binaryBytes && !binary?.encrypted) addText(binaryPath, 'app', binaryBytes);
  for (const entry of files) {
    if (!entry.name.startsWith(`${appPath}/`) || entry.name === binaryPath) continue;
    const inFramework = entry.name.includes('/Frameworks/');
    if (TEXT_EXTENSIONS.test(entry.name)) addText(entry.name, inFramework ? 'framework' : 'app', read(entry));
    else if (FRAMEWORK_BINARY.test(entry.name)) addText(entry.name, 'framework', read(entry));
    else if (EXTENSION_BINARY.test(entry.name)) addText(entry.name, 'app', read(entry));
  }

  const facts: IpaFacts = {
    appPath,
    infoPlistPath: infoEntry.name,
    infoPlist,
    entitlements,
    entitlementsPath,
    binaryPath,
    binary,
    files: files.map((entry) => ({ path: entry.name, size: entry.size })),
    texts,
  };
  const findings = evaluateIpa(facts, { maxEvidenceSamples: limits.maxEvidenceSamples });
  return {
    app: {
      bundleId: text(infoPlist.CFBundleIdentifier),
      name: text(infoPlist.CFBundleDisplayName) || text(infoPlist.CFBundleName),
      version: text(infoPlist.CFBundleShortVersionString),
      build: text(infoPlist.CFBundleVersion),
      minimumOS: text(infoPlist.MinimumOSVersion),
      executable,
    },
    entitlementsSource,
    filesInArchive: files.length,
    filesInspected: inspected,
    filesSkipped: skipped,
    summary: summarizeFindings(findings),
    findings,
  };
}
