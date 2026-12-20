import type { Finding, SeveritySummary } from './owasp';
import type { ReportFinding, StaticReport } from './staticReport';
import type { StaticScanResult } from './staticScanner';

/** Command-line static analysis for CI: scan a directory, write reports, and set the exit code. */

/** Process exit codes. */
export const EXIT_OK = 0;
/** At least one finding at or above the --fail-on severity. */
export const EXIT_FINDINGS = 1;
/** Invalid arguments or a scan that could not run. */
export const EXIT_ERROR = 2;

/** Severities from most to least severe; --fail-on accepts these or "none". */
export const SEVERITY_ORDER = ['critical', 'high', 'medium', 'low', 'info'] as const;
export type Severity = (typeof SEVERITY_ORDER)[number];
export type FailOn = Severity | 'none';
/** Default threshold: fail only on high or critical findings. */
export const DEFAULT_FAIL_ON: FailOn = 'high';

const OUTPUT_OPTIONS = { '--sarif': 'sarif', '--json': 'json', '--markdown': 'markdown', '--html': 'html' } as const;
type OutputKind = (typeof OUTPUT_OPTIONS)[keyof typeof OUTPUT_OPTIONS];

export const USAGE = [
  'Usage: static-scan <source-dir> [--sarif <file>] [--json <file>] [--markdown <file>] [--html <file>]',
  '                   [--fail-on critical|high|medium|low|info|none] [--uri-prefix <path>]',
  '',
  'Scans source files locally; nothing is sent over the network.',
  `Exit codes: ${EXIT_OK} no findings at or above --fail-on (default ${DEFAULT_FAIL_ON}), ${EXIT_FINDINGS} such findings exist, ${EXIT_ERROR} error.`,
  '--uri-prefix prepends a repository-relative folder to SARIF file paths when <source-dir> is not the repository root.',
].join('\n');

export interface StaticScanArguments {
  sourceDir: string;
  outputs: Partial<Record<OutputKind, string>>;
  failOn: FailOn;
  uriPrefix: string;
  help: boolean;
}

export class UsageError extends Error {}

function isFailOn(value: string): value is FailOn {
  return value === 'none' || (SEVERITY_ORDER as readonly string[]).includes(value);
}

function isOutputOption(value: string): value is keyof typeof OUTPUT_OPTIONS {
  return Object.prototype.hasOwnProperty.call(OUTPUT_OPTIONS, value);
}

/** Normalize a repository-relative folder: forward slashes, no leading "./" or "/", no trailing "/", no "..". */
export function normalizeUriPrefix(value: string): string {
  const parts = value.replace(/\\/g, '/').split('/').filter((part) => part !== '' && part !== '.');
  if (parts.some((part) => part === '..')) throw new UsageError('--uri-prefix must stay inside the repository');
  return parts.join('/');
}

export function parseStaticScanArguments(argv: readonly string[]): StaticScanArguments {
  const result: StaticScanArguments = { sourceDir: '', outputs: {}, failOn: DEFAULT_FAIL_ON, uriPrefix: '', help: false };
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
    } else if (argument === '--uri-prefix') result.uriPrefix = normalizeUriPrefix(value);
    else throw new UsageError(`Unknown option: ${argument}`);
  }
  if (result.help) return result;
  if (positional.length !== 1 || !positional[0]) throw new UsageError('Give exactly one source directory');
  result.sourceDir = positional[0];
  return result;
}

/** Number of findings at or above the threshold. */
export function countAtOrAbove(summary: SeveritySummary, failOn: FailOn): number {
  if (failOn === 'none') return 0;
  const limit = SEVERITY_ORDER.indexOf(failOn);
  return SEVERITY_ORDER.slice(0, limit + 1).reduce((total, severity) => total + (summary[severity] ?? 0), 0);
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Return a copy of a SARIF log whose result file paths start with the given repository folder. */
export function prefixSarifUris<T>(sarif: T, prefix: string): T {
  if (!prefix) return sarif;
  const copy: unknown = JSON.parse(JSON.stringify(sarif));
  const runs = record(copy) && Array.isArray(copy.runs) ? copy.runs : [];
  for (const run of runs) {
    const results = record(run) && Array.isArray(run.results) ? run.results : [];
    for (const result of results) {
      const locations = record(result) && Array.isArray(result.locations) ? result.locations : [];
      for (const location of locations) {
        const artifact = record(location) && record(location.physicalLocation) ? location.physicalLocation.artifactLocation : undefined;
        if (record(artifact) && typeof artifact.uri === 'string' && artifact.uri) artifact.uri = `${prefix.split('/').map(encodeURIComponent).join('/')}/${artifact.uri}`;
      }
    }
  }
  return copy as T;
}

/** Scanner findings always carry these texts; fill gaps defensively so reports never print "undefined". */
export function toReportFinding(item: Finding): ReportFinding {
  return { ...item, title: item.title ?? item.id, severity: item.severity ?? 'info', location: item.location ?? '', evidence: item.evidence ?? '', remediation: item.remediation ?? '' };
}

export interface StaticScanCliDeps {
  scanStatic: (options: { sourceDir: string }) => StaticScanResult;
  renderSarif: (report: StaticReport) => unknown;
  renderMarkdown: (report: StaticReport) => string;
  renderHtml: (report: StaticReport) => string;
  createRunId: (now: Date) => string;
  writeFile: (file: string, content: string) => void;
  stdout: (line: string) => void;
  stderr: (line: string) => void;
  now: () => Date;
}

export function createStaticScanCli(deps: StaticScanCliDeps) {
  function run(argv: readonly string[]): number {
    let options: StaticScanArguments;
    try { options = parseStaticScanArguments(argv); } catch (error) {
      if (!(error instanceof UsageError)) throw error;
      deps.stderr(`${error.message}\n\n${USAGE}`);
      return EXIT_ERROR;
    }
    if (options.help) { deps.stdout(USAGE); return EXIT_OK; }
    try {
      const scan = deps.scanStatic({ sourceDir: options.sourceDir });
      const now = deps.now();
      const report: StaticReport = { runId: deps.createRunId(now), generatedAt: now.toISOString(), sourceDir: scan.sourceDir, filesScanned: scan.filesScanned, summary: scan.summary, findings: scan.findings.map(toReportFinding) };
      const writers: Record<OutputKind, () => string> = {
        sarif: () => JSON.stringify(prefixSarifUris(deps.renderSarif(report), options.uriPrefix), null, 2) + '\n',
        json: () => JSON.stringify(report, null, 2) + '\n',
        markdown: () => deps.renderMarkdown(report),
        html: () => deps.renderHtml(report),
      };
      for (const [kind, file] of Object.entries(options.outputs) as Array<[OutputKind, string]>) deps.writeFile(file, writers[kind]());
      const blocking = countAtOrAbove(scan.summary, options.failOn);
      const counts = SEVERITY_ORDER.map((severity) => `${severity} ${scan.summary[severity] ?? 0}`).join(', ');
      deps.stdout(`Scanned ${scan.filesScanned} files: ${scan.findings.length} findings (${counts}).`);
      if (blocking) deps.stdout(`${blocking} findings at or above ${options.failOn}.`);
      return blocking ? EXIT_FINDINGS : EXIT_OK;
    } catch (error) {
      deps.stderr(error instanceof Error ? error.message : String(error));
      return EXIT_ERROR;
    }
  }
  return { run };
}
