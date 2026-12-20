import { summarizeFindings, type Finding, type SeveritySummary } from './owasp';
import type { ReportFinding } from './staticReport';
import { countAtOrAbove, DEFAULT_FAIL_ON, EXIT_ERROR, EXIT_FINDINGS, EXIT_OK, SEVERITY_ORDER, toReportFinding, UsageError, type FailOn } from './staticScanCli';

/** Command-line dynamic assessment for CI: crawl an authorized URL (optionally through ZAP), write reports, set the exit code. */

/** Environment variable that carries the ZAP API key, so the key never appears in process arguments or logs. */
export const ZAP_API_KEY_ENV = 'WSH_ZAP_API_KEY';
/** Upper bounds accepted on the command line; the scanner applies its own defaults below these. */
export const MAX_PAGES_LIMIT = 500;
export const MAX_DEPTH_LIMIT = 10;
/** ZAP active-scan wait accepted on the command line, in minutes. */
export const ZAP_WAIT_MINUTES_MIN = 1;
export const ZAP_WAIT_MINUTES_MAX = 30;
const MS_PER_MINUTE = 60_000;

const OUTPUT_OPTIONS = { '--json': 'json', '--markdown': 'markdown' } as const;
type OutputKind = (typeof OUTPUT_OPTIONS)[keyof typeof OUTPUT_OPTIONS];
const FLAG_OPTIONS = new Set(['--active', '--confirm-authorized', '--fail-on-new-only', '--help', '-h']);

export const USAGE = [
  'Usage: dynamic-scan <url> [--json <file>] [--markdown <file>] [--fail-on critical|high|medium|low|info|none]',
  '                    [--max-pages <n>] [--max-depth <n>] [--scenario <file>]',
  '                    [--zap-url <url> [--zap-proxy <url>] [--zap-wait-minutes <n>]]',
  '                    [--active --confirm-authorized] [--baseline <previous.json> [--fail-on-new-only]]',
  '',
  'Scan only systems you own or are explicitly authorized to test.',
  'Without --active the browser only reads pages (passive). --active sends test requests and, with ZAP, starts a ZAP Active Scan;',
  'it requires --confirm-authorized. Run it against staging, not production.',
  `--zap-url connects to a running ZAP API; the API key, if any, is read from ${ZAP_API_KEY_ENV}.`,
  '--baseline compares with an earlier --json report and lists new and resolved findings.',
  `Exit codes: ${EXIT_OK} no findings at or above --fail-on (default ${DEFAULT_FAIL_ON}), ${EXIT_FINDINGS} such findings exist, ${EXIT_ERROR} error.`,
].join('\n');

export interface DynamicScanArguments {
  targetUrl: string;
  outputs: Partial<Record<OutputKind, string>>;
  failOn: FailOn;
  maxPages: number | undefined;
  maxDepth: number | undefined;
  scenarioFile: string | undefined;
  zapUrl: string | undefined;
  zapProxy: string | undefined;
  zapWaitMinutes: number | undefined;
  active: boolean;
  confirmAuthorized: boolean;
  baselineFile: string | undefined;
  failOnNewOnly: boolean;
  help: boolean;
}

function isFailOn(value: string): value is FailOn {
  return value === 'none' || (SEVERITY_ORDER as readonly string[]).includes(value);
}

function isOutputOption(value: string): value is keyof typeof OUTPUT_OPTIONS {
  return Object.prototype.hasOwnProperty.call(OUTPUT_OPTIONS, value);
}

function boundedInteger(option: string, value: string, min: number, max: number): number {
  if (!/^\d+$/.test(value)) throw new UsageError(`${option} must be a whole number`);
  const number = Number(value);
  if (number < min || number > max) throw new UsageError(`${option} must be between ${min} and ${max}`);
  return number;
}

function httpUrl(option: string, value: string): string {
  let url: URL;
  try { url = new URL(value); } catch { throw new UsageError(`${option} must be an http(s) URL`); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new UsageError(`${option} must be an http(s) URL`);
  return url.href;
}

export function parseDynamicScanArguments(argv: readonly string[]): DynamicScanArguments {
  const result: DynamicScanArguments = { targetUrl: '', outputs: {}, failOn: DEFAULT_FAIL_ON, maxPages: undefined, maxDepth: undefined, scenarioFile: undefined, zapUrl: undefined, zapProxy: undefined, zapWaitMinutes: undefined, active: false, confirmAuthorized: false, baselineFile: undefined, failOnNewOnly: false, help: false };
  const positional: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index] ?? '';
    if (FLAG_OPTIONS.has(argument)) {
      if (argument === '--help' || argument === '-h') result.help = true;
      else if (argument === '--active') result.active = true;
      else if (argument === '--confirm-authorized') result.confirmAuthorized = true;
      else result.failOnNewOnly = true;
      continue;
    }
    if (!argument.startsWith('--')) { positional.push(argument); continue; }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new UsageError(`${argument} needs a value`);
    index += 1;
    if (isOutputOption(argument)) result.outputs[OUTPUT_OPTIONS[argument]] = value;
    else if (argument === '--fail-on') {
      if (!isFailOn(value)) throw new UsageError(`--fail-on must be one of ${[...SEVERITY_ORDER, 'none'].join(', ')}`);
      result.failOn = value;
    } else if (argument === '--max-pages') result.maxPages = boundedInteger(argument, value, 1, MAX_PAGES_LIMIT);
    else if (argument === '--max-depth') result.maxDepth = boundedInteger(argument, value, 0, MAX_DEPTH_LIMIT);
    else if (argument === '--scenario') result.scenarioFile = value;
    else if (argument === '--zap-url') result.zapUrl = httpUrl(argument, value);
    else if (argument === '--zap-proxy') result.zapProxy = httpUrl(argument, value);
    else if (argument === '--zap-wait-minutes') result.zapWaitMinutes = boundedInteger(argument, value, ZAP_WAIT_MINUTES_MIN, ZAP_WAIT_MINUTES_MAX);
    else if (argument === '--baseline') result.baselineFile = value;
    else throw new UsageError(`Unknown option: ${argument}`);
  }
  if (result.help) return result;
  if (positional.length !== 1 || !positional[0]) throw new UsageError('Give exactly one target URL');
  result.targetUrl = httpUrl('The target', positional[0]);
  if (result.active && !result.confirmAuthorized) throw new UsageError('--active sends test requests to the target; add --confirm-authorized to confirm you are authorized to test it');
  if ((result.zapProxy || result.zapWaitMinutes !== undefined) && !result.zapUrl) throw new UsageError('--zap-proxy and --zap-wait-minutes need --zap-url');
  if (result.failOnNewOnly && !result.baselineFile) throw new UsageError('--fail-on-new-only needs --baseline');
  return result;
}

/** Stable identity of a finding across runs: rule and location. */
export function findingKey(item: { id: string; location?: string | undefined }): string {
  return `${item.id}\u0000${item.location ?? ''}`;
}

export interface BaselineComparison {
  added: ReportFinding[];
  resolved: ReportFinding[];
  unchanged: number;
}

export function compareWithBaseline(current: readonly ReportFinding[], baseline: readonly ReportFinding[]): BaselineComparison {
  const previous = new Set(baseline.map(findingKey));
  const now = new Set(current.map(findingKey));
  const added = current.filter((item) => !previous.has(findingKey(item)));
  return { added, resolved: baseline.filter((item) => !now.has(findingKey(item))), unchanged: current.length - added.length };
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Read the findings of an earlier --json report; anything else is rejected. */
export function parseBaselineReport(text: string): ReportFinding[] {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Error('The baseline is not valid JSON'); }
  const findings = record(data) ? data['findings'] : undefined;
  if (!Array.isArray(findings)) throw new Error('The baseline has no findings list; give a report written by --json');
  return findings.filter(record).filter((item): item is Record<string, unknown> & { id: string } => typeof item['id'] === 'string').map((item) => ({
    ...item,
    id: item.id,
    title: typeof item['title'] === 'string' ? item['title'] : item.id,
    severity: typeof item['severity'] === 'string' ? item['severity'] : 'info',
    location: typeof item['location'] === 'string' ? item['location'] : '',
    evidence: typeof item['evidence'] === 'string' ? item['evidence'] : '',
    remediation: typeof item['remediation'] === 'string' ? item['remediation'] : '',
  }));
}

export interface DynamicScanReport {
  tool: 'web-security-hub dynamic-scan';
  generatedAt: string;
  targetUrl: string;
  mode: string;
  pagesScanned: number;
  zap: unknown;
  summary: SeveritySummary;
  findings: ReportFinding[];
  baseline?: { added: number; resolved: number; unchanged: number } | undefined;
}

function cell(value: unknown): string {
  return String(value ?? '').replace(/[\\|]/g, '\\$&').replace(/\r?\n/g, ' ');
}

function findingRows(items: readonly ReportFinding[]): string[] {
  return ['| Severity | Rule | OWASP | Location | Evidence |', '|---|---|---|---|---|', ...items.map((item) => `| ${cell(item.severity)} | ${cell(item.title)} (\`${cell(item.id)}\`) | ${cell(item.owasp?.id || 'UNMAPPED')} | ${cell(item.location)} | ${cell(item.evidence)} |`)];
}

export function renderDynamicMarkdown(report: DynamicScanReport, comparison?: BaselineComparison): string {
  const counts = SEVERITY_ORDER.map((severity) => `| ${severity} | ${report.summary[severity] ?? 0} |`);
  const lines = ['# Web Security Hub — Dynamic Assessment', '', `- Target: ${report.targetUrl}`, `- Mode: ${report.mode}`, `- Generated: ${report.generatedAt}`, `- Pages scanned: ${report.pagesScanned}`, `- Findings: ${report.findings.length}`, '', '| Severity | Count |', '|---|---:|', ...counts, ''];
  if (comparison) {
    lines.push('## Compared with the baseline', '', `New ${comparison.added.length} · resolved ${comparison.resolved.length} · unchanged ${comparison.unchanged}`, '');
    if (comparison.added.length) lines.push('### New findings', '', ...findingRows(comparison.added), '');
    if (comparison.resolved.length) lines.push('### Resolved findings', '', ...findingRows(comparison.resolved), '');
  }
  lines.push('## All findings', '');
  lines.push(...(report.findings.length ? findingRows(report.findings) : ['No findings were reported.']), '');
  lines.push('Findings are leads for review; a run with no findings does not prove the target is safe.', '');
  return lines.join('\n');
}

export interface DynamicScanResult {
  mode: string;
  pages: readonly unknown[];
  zap?: unknown;
  findings: readonly Finding[];
}

export interface DynamicScanRequest {
  targetUrl: string;
  maxPages?: number | undefined;
  maxDepth?: number | undefined;
  allowActiveScan: boolean;
  scenario?: unknown;
  zap?: { enabled: true; baseUrl: string; proxyUrl?: string | undefined; apiKey?: string | undefined; maxWaitMs?: number | undefined } | undefined;
  onProgress: (line: string) => void;
}

export interface DynamicScanCliDeps {
  scanDynamic: (request: DynamicScanRequest) => Promise<DynamicScanResult>;
  readFile: (file: string) => string;
  writeFile: (file: string, content: string) => void;
  zapApiKey: () => string | undefined;
  stdout: (line: string) => void;
  stderr: (line: string) => void;
  now: () => Date;
}

export function createDynamicScanCli(deps: DynamicScanCliDeps) {
  async function run(argv: readonly string[]): Promise<number> {
    let options: DynamicScanArguments;
    try { options = parseDynamicScanArguments(argv); } catch (error) {
      if (!(error instanceof UsageError)) throw error;
      deps.stderr(`${error.message}\n\n${USAGE}`);
      return EXIT_ERROR;
    }
    if (options.help) { deps.stdout(USAGE); return EXIT_OK; }
    try {
      const baseline = options.baselineFile ? parseBaselineReport(deps.readFile(options.baselineFile)) : undefined;
      let scenario: unknown;
      if (options.scenarioFile) {
        try { scenario = JSON.parse(deps.readFile(options.scenarioFile)); } catch (error) {
          throw new Error(`Could not read the scenario: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      const zap = options.zapUrl ? { enabled: true as const, baseUrl: options.zapUrl, proxyUrl: options.zapProxy, apiKey: deps.zapApiKey(), maxWaitMs: options.zapWaitMinutes === undefined ? undefined : options.zapWaitMinutes * MS_PER_MINUTE } : undefined;
      const scan = await deps.scanDynamic({ targetUrl: options.targetUrl, maxPages: options.maxPages, maxDepth: options.maxDepth, allowActiveScan: options.active, scenario, zap, onProgress: deps.stderr });
      const findings = scan.findings.map(toReportFinding);
      const summary = summarizeFindings(scan.findings);
      const comparison = baseline ? compareWithBaseline(findings, baseline) : undefined;
      const report: DynamicScanReport = { tool: 'web-security-hub dynamic-scan', generatedAt: deps.now().toISOString(), targetUrl: options.targetUrl, mode: scan.mode, pagesScanned: scan.pages.length, zap: scan.zap, summary, findings, baseline: comparison && { added: comparison.added.length, resolved: comparison.resolved.length, unchanged: comparison.unchanged } };
      const writers: Record<OutputKind, () => string> = {
        json: () => JSON.stringify(report, null, 2) + '\n',
        markdown: () => renderDynamicMarkdown(report, comparison),
      };
      for (const [kind, file] of Object.entries(options.outputs) as Array<[OutputKind, string]>) deps.writeFile(file, writers[kind]());
      const counts = SEVERITY_ORDER.map((severity) => `${severity} ${summary[severity] ?? 0}`).join(', ');
      deps.stdout(`Scanned ${scan.pages.length} pages (${scan.mode}): ${findings.length} findings (${counts}).`);
      if (comparison) deps.stdout(`Compared with the baseline: ${comparison.added.length} new, ${comparison.resolved.length} resolved.`);
      const gated = options.failOnNewOnly && comparison ? summarizeFindings(comparison.added) : summary;
      const blocking = countAtOrAbove(gated, options.failOn);
      if (blocking) deps.stdout(`${blocking} ${options.failOnNewOnly ? 'new ' : ''}findings at or above ${options.failOn}.`);
      return blocking ? EXIT_FINDINGS : EXIT_OK;
    } catch (error) {
      deps.stderr(error instanceof Error ? error.message : String(error));
      return EXIT_ERROR;
    }
  }
  return { run };
}
