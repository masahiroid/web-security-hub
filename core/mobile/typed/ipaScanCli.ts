import { countAtOrAbove, DEFAULT_FAIL_ON, EXIT_ERROR, EXIT_FINDINGS, EXIT_OK, SEVERITY_ORDER, UsageError, type FailOn } from '../../security/typed/staticScanCli';
import { IpaFormatError, scanIpaArchive } from './ipa/ipaInspector';
import { DEFAULT_IPA_SCAN_LIMITS, type IpaScanLimits } from './ipa/ipaPolicy';
import { createIpaRunId, renderIpaHtml, renderIpaMarkdown, renderIpaSarif, type IpaReport } from './ipa/ipaReport';
import { openZip } from './ipa/zipArchive';

/** Command-line static inspection of an iOS app archive (.ipa). Reads the file locally; nothing is sent over the network. */

const OUTPUT_OPTIONS = { '--sarif': 'sarif', '--json': 'json', '--markdown': 'markdown', '--html': 'html' } as const;
type OutputKind = (typeof OUTPUT_OPTIONS)[keyof typeof OUTPUT_OPTIONS];

export const USAGE = [
  'Usage: ipa-scan <app.ipa> [--json <file>] [--markdown <file>] [--html <file>] [--sarif <file>]',
  '                [--fail-on critical|high|medium|low|info|none]',
  '',
  'Inspects an iOS app archive locally: App Transport Security, URL schemes, entitlements,',
  'binary hardening, embedded credentials, plain-HTTP and non-production endpoints, and bundled files.',
  'Use an Ad Hoc or Development build; App Store binaries are encrypted and only partly readable.',
  `Exit codes: ${EXIT_OK} no findings at or above --fail-on (default ${DEFAULT_FAIL_ON}), ${EXIT_FINDINGS} such findings exist, ${EXIT_ERROR} error.`,
].join('\n');

export interface IpaScanArguments {
  ipaPath: string;
  outputs: Partial<Record<OutputKind, string>>;
  failOn: FailOn;
  help: boolean;
}

function isFailOn(value: string): value is FailOn {
  return value === 'none' || (SEVERITY_ORDER as readonly string[]).includes(value);
}

function isOutputOption(value: string): value is keyof typeof OUTPUT_OPTIONS {
  return Object.prototype.hasOwnProperty.call(OUTPUT_OPTIONS, value);
}

export function parseIpaScanArguments(argv: readonly string[]): IpaScanArguments {
  const result: IpaScanArguments = { ipaPath: '', outputs: {}, failOn: DEFAULT_FAIL_ON, help: false };
  const positional: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index] ?? '';
    if (argument === '--help' || argument === '-h') { result.help = true; continue; }
    if (!argument.startsWith('--')) { positional.push(argument); continue; }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new UsageError(`${argument} needs a value`);
    index += 1;
    if (isOutputOption(argument)) result.outputs[OUTPUT_OPTIONS[argument]] = value;
    else if (argument === '--fail-on') {
      if (!isFailOn(value)) throw new UsageError(`--fail-on must be one of ${[...SEVERITY_ORDER, 'none'].join(', ')}`);
      result.failOn = value;
    } else throw new UsageError(`Unknown option: ${argument}`);
  }
  if (result.help) return result;
  if (positional.length !== 1 || !positional[0]) throw new UsageError('Give exactly one .ipa file');
  result.ipaPath = positional[0];
  return result;
}

export interface IpaScanCliDeps {
  fileSize: (file: string) => number;
  readFile: (file: string) => Uint8Array;
  baseName: (file: string) => string;
  writeFile: (file: string, content: string) => void;
  stdout: (line: string) => void;
  stderr: (line: string) => void;
  now: () => Date;
  limits?: IpaScanLimits;
}

export function createIpaScanCli(deps: IpaScanCliDeps) {
  const limits = deps.limits ?? DEFAULT_IPA_SCAN_LIMITS;
  function run(argv: readonly string[]): number {
    let options: IpaScanArguments;
    try { options = parseIpaScanArguments(argv); } catch (error) {
      if (!(error instanceof UsageError)) throw error;
      deps.stderr(`${error.message}\n\n${USAGE}`);
      return EXIT_ERROR;
    }
    if (options.help) { deps.stdout(USAGE); return EXIT_OK; }
    try {
      const size = deps.fileSize(options.ipaPath);
      if (size > limits.maxArchiveBytes) throw new IpaFormatError(`IPA is larger than ${limits.maxArchiveBytes} bytes`);
      const archive = openZip(deps.readFile(options.ipaPath), limits);
      const scan = scanIpaArchive(archive, limits);
      const now = deps.now();
      const report: IpaReport = { runId: createIpaRunId(now), generatedAt: now.toISOString(), ipa: deps.baseName(options.ipaPath), ...scan };
      const writers: Record<OutputKind, () => string> = {
        sarif: () => JSON.stringify(renderIpaSarif(report), null, 2) + '\n',
        json: () => JSON.stringify(report, null, 2) + '\n',
        markdown: () => renderIpaMarkdown(report),
        html: () => renderIpaHtml(report),
      };
      for (const [kind, file] of Object.entries(options.outputs) as Array<[OutputKind, string]>) deps.writeFile(file, writers[kind]());
      const blocking = countAtOrAbove(scan.summary, options.failOn);
      const counts = SEVERITY_ORDER.map((severity) => `${severity} ${scan.summary[severity] ?? 0}`).join(', ');
      deps.stdout(`${scan.app.bundleId || report.ipa}: ${scan.filesInspected} of ${scan.filesInArchive} files inspected, ${scan.findings.length} findings (${counts}).`);
      if (scan.filesSkipped) deps.stdout(`${scan.filesSkipped} files were too large to inspect.`);
      if (blocking) deps.stdout(`${blocking} findings at or above ${options.failOn}.`);
      return blocking ? EXIT_FINDINGS : EXIT_OK;
    } catch (error) {
      deps.stderr(error instanceof Error ? error.message : String(error));
      return EXIT_ERROR;
    }
  }
  return { run };
}
