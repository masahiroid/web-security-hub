import { summarizeFindings } from '../../security/typed/owasp';
import { compareWithBaseline, parseBaselineReport, type BaselineComparison } from '../../security/typed/dynamicScanCli';
import { countAtOrAbove, DEFAULT_FAIL_ON, EXIT_ERROR, EXIT_FINDINGS, EXIT_OK, SEVERITY_ORDER, toReportFinding, UsageError, type FailOn } from '../../security/typed/staticScanCli';
import type { ReportFinding } from '../../security/typed/staticReport';
import { DEFAULT_ZAP_BASE_URL } from '../../security/typed/zapClient';
import type { MobileScanRequest, MobileScanResult } from './dynamic/mobileScanService';
import type { ProxyEndpoint } from './dynamic/systemProxy';

/** Command line for the iOS simulator dynamic scan through ZAP. */

export const ZAP_API_KEY_ENV = 'WSH_ZAP_API_KEY';
/** Name of the ZAP session each run starts, so earlier traffic never mixes into the report. */
export const ZAP_SESSION_PREFIX = 'wsh-mobile-';

const OUTPUT_OPTIONS = { '--json': 'json', '--markdown': 'markdown' } as const;
type OutputKind = (typeof OUTPUT_OPTIONS)[keyof typeof OUTPUT_OPTIONS];
const FLAGS = ['--system-proxy', '--no-install-ca', '--fail-on-new-only', '--active', '--confirm-authorized', '--help', '-h'] as const;

export const USAGE = [
  'Usage: mobile-scan --device <name|udid> (--app <path.app> | --bundle-id <id>) [--scenario <steps.json>]',
  '                   [--host <api.example.com>]... [--zap-url <url>] [--zap-proxy <url>]',
  '                   [--system-proxy] [--network-service <name>] [--no-install-ca] [--active --confirm-authorized]',
  '                   [--json <file>] [--markdown <file>] [--baseline <report.json>] [--fail-on-new-only]',
  '                   [--fail-on critical|high|medium|low|info|none]',
  '',
  'Runs an app on a booted iOS Simulator while ZAP records and passively scans its traffic.',
  'The simulator uses the Mac\'s proxy: --system-proxy points it at ZAP for the run (if macOS refuses, sudo asks for a password)',
  'and restores the previous setting afterwards, also on failure or Ctrl+C. Without it, set the proxy yourself.',
  '--host limits findings to the app\'s own servers and reports any of them whose traffic ZAP did not see',
  '(certificate pinning or a scenario that did not reach them). Scan only systems you are authorized to test.',
  '--active (with --confirm-authorized and at least one --host) then runs ZAP active scan rules against the',
  'in-scope sites the app contacted. It sends attack requests: use a staging environment, not production.',
  `Exit codes: ${EXIT_OK} no findings at or above --fail-on (default ${DEFAULT_FAIL_ON}), ${EXIT_FINDINGS} such findings exist, ${EXIT_ERROR} error.`,
].join('\n');

export interface MobileScanArguments {
  device: string;
  app: string | undefined;
  bundleId: string | undefined;
  scenarioFile: string | undefined;
  hosts: string[];
  zapUrl: string;
  zapProxy: string;
  systemProxy: boolean;
  networkService: string | undefined;
  installCertificate: boolean;
  outputs: Partial<Record<OutputKind, string>>;
  baselineFile: string | undefined;
  failOnNewOnly: boolean;
  failOn: FailOn;
  active: boolean;
  confirmAuthorized: boolean;
  help: boolean;
}

function isFailOn(value: string): value is FailOn {
  return value === 'none' || (SEVERITY_ORDER as readonly string[]).includes(value);
}

function httpUrl(option: string, value: string): string {
  let url: URL;
  try { url = new URL(value); } catch { throw new UsageError(`${option} must be an http(s) URL`); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new UsageError(`${option} must be an http(s) URL`);
  return value;
}

/** Host and port of a proxy URL such as http://127.0.0.1:8090. */
export function proxyEndpoint(value: string): ProxyEndpoint {
  const url = new URL(value);
  const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
  return { host: url.hostname, port };
}

export function parseMobileScanArguments(argv: readonly string[]): MobileScanArguments {
  const result: MobileScanArguments = {
    device: '', app: undefined, bundleId: undefined, scenarioFile: undefined, hosts: [], zapUrl: DEFAULT_ZAP_BASE_URL, zapProxy: DEFAULT_ZAP_BASE_URL,
    systemProxy: false, networkService: undefined, installCertificate: true, outputs: {}, baselineFile: undefined, failOnNewOnly: false, failOn: DEFAULT_FAIL_ON, active: false, confirmAuthorized: false, help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index] ?? '';
    if ((FLAGS as readonly string[]).includes(argument)) {
      if (argument === '--system-proxy') result.systemProxy = true;
      else if (argument === '--no-install-ca') result.installCertificate = false;
      else if (argument === '--fail-on-new-only') result.failOnNewOnly = true;
      else if (argument === '--active') result.active = true;
      else if (argument === '--confirm-authorized') result.confirmAuthorized = true;
      else result.help = true;
      continue;
    }
    if (!argument.startsWith('--')) throw new UsageError(`Unexpected argument: ${argument}`);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new UsageError(`${argument} needs a value`);
    index += 1;
    switch (argument) {
      case '--device': result.device = value; break;
      case '--app': result.app = value; break;
      case '--bundle-id': result.bundleId = value; break;
      case '--scenario': result.scenarioFile = value; break;
      case '--host': result.hosts.push(value); break;
      case '--zap-url': result.zapUrl = httpUrl(argument, value); break;
      case '--zap-proxy': result.zapProxy = httpUrl(argument, value); break;
      case '--network-service': result.networkService = value; break;
      case '--baseline': result.baselineFile = value; break;
      case '--json': case '--markdown': result.outputs[OUTPUT_OPTIONS[argument]] = value; break;
      case '--fail-on':
        if (!isFailOn(value)) throw new UsageError(`--fail-on must be one of ${[...SEVERITY_ORDER, 'none'].join(', ')}`);
        result.failOn = value;
        break;
      default: throw new UsageError(`Unknown option: ${argument}`);
    }
  }
  if (result.help) return result;
  if (!result.device) throw new UsageError('--device is required');
  if (Boolean(result.app) === Boolean(result.bundleId)) throw new UsageError('Give exactly one of --app or --bundle-id');
  if (result.failOnNewOnly && !result.baselineFile) throw new UsageError('--fail-on-new-only needs --baseline');
  if (result.active && !result.confirmAuthorized) throw new UsageError('--active sends attack requests; add --confirm-authorized to confirm you are authorized to test these servers');
  if (result.active && !result.hosts.length) throw new UsageError('--active needs --host: the simulator also carries other services\' traffic');
  return result;
}

/** Accept either {"steps": [...]} or a bare array of steps. */
export function scenarioSteps(text: string): unknown[] {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Error('The scenario is not valid JSON'); }
  if (Array.isArray(data)) return data;
  const steps = typeof data === 'object' && data !== null ? (data as Record<string, unknown>)['steps'] : undefined;
  if (!Array.isArray(steps)) throw new Error('The scenario needs a "steps" array');
  return steps;
}

export interface MobileScanReport {
  tool: 'web-security-hub mobile-scan';
  generatedAt: string;
  device: MobileScanResult['device'];
  app: string;
  zapVersion: string;
  steps: number;
  hostsInScope: readonly string[];
  observedHosts: readonly string[];
  passiveScanComplete: boolean;
  activeScans: MobileScanResult['activeScans'];
  summary: MobileScanResult['summary'];
  findings: ReportFinding[];
  baseline?: { added: number; resolved: number; unchanged: number } | undefined;
}

function cell(value: unknown): string {
  return String(value ?? '').replace(/[\\|]/g, '\\$&').replace(/\r?\n/g, ' ');
}

function rows(items: readonly ReportFinding[]): string[] {
  return ['| Severity | Rule | Location | Evidence | Remediation |', '|---|---|---|---|---|', ...items.map((item) => `| ${cell(item.severity)} | ${cell(item.title)} (\`${cell(item.id)}\`) | ${cell(item.location)} | ${cell(item.evidence)} | ${cell(item.remediation)} |`)];
}

export function renderMobileMarkdown(report: MobileScanReport, comparison?: BaselineComparison): string {
  const lines = [
    '# Web Security Hub — iOS App Dynamic Scan', '',
    `- App: ${cell(report.app)}`,
    `- Simulator: ${cell(report.device.name)} (${cell(report.device.runtime)})`,
    `- ZAP: ${cell(report.zapVersion)}${report.passiveScanComplete ? '' : ' — passive scan did not finish in time; results may be incomplete'}`,
    `- Generated: ${report.generatedAt}`,
    `- Scenario steps: ${report.steps}`,
    `- Active scan: ${report.activeScans.length ? report.activeScans.map((scan) => `${cell(scan.site)}${scan.completed ? '' : ' (did not finish in time)'}`).join(', ') : 'not run'}`,
    `- Hosts in scope: ${report.hostsInScope.length ? report.hostsInScope.map(cell).join(', ') : 'all'}`,
    `- Hosts observed: ${report.observedHosts.length ? report.observedHosts.map(cell).join(', ') : 'none'}`,
    `- Findings: ${report.findings.length}`, '',
    '| Severity | Count |', '|---|---:|', ...SEVERITY_ORDER.map((severity) => `| ${severity} | ${report.summary[severity] ?? 0} |`), '',
  ];
  if (comparison) {
    lines.push('## Compared with the baseline', '', `New ${comparison.added.length} · resolved ${comparison.resolved.length} · unchanged ${comparison.unchanged}`, '');
    if (comparison.added.length) lines.push('### New findings', '', ...rows(comparison.added), '');
    if (comparison.resolved.length) lines.push('### Resolved findings', '', ...rows(comparison.resolved), '');
  }
  lines.push('## All findings', '', ...(report.findings.length ? rows(report.findings) : ['No findings were reported.']), '');
  lines.push('Findings are leads for review; a run with no findings does not prove the app or its servers are safe.', '');
  return lines.join('\n');
}

export interface MobileScanCliDeps {
  scan: (request: MobileScanRequest, zap: { baseUrl: string; apiKey: string | undefined }) => Promise<MobileScanResult>;
  readFile: (file: string) => string;
  writeFile: (file: string, content: string) => void;
  zapApiKey: () => string | undefined;
  stdout: (line: string) => void;
  stderr: (line: string) => void;
  now: () => Date;
}

export function createMobileScanCli(deps: MobileScanCliDeps) {
  async function run(argv: readonly string[]): Promise<number> {
    let options: MobileScanArguments;
    try { options = parseMobileScanArguments(argv); } catch (error) {
      if (!(error instanceof UsageError)) throw error;
      deps.stderr(`${error.message}\n\n${USAGE}`);
      return EXIT_ERROR;
    }
    if (options.help) { deps.stdout(USAGE); return EXIT_OK; }
    try {
      const baseline = options.baselineFile ? parseBaselineReport(deps.readFile(options.baselineFile)) : undefined;
      const steps = options.scenarioFile ? scenarioSteps(deps.readFile(options.scenarioFile)) : [];
      const now = deps.now();
      const result = await deps.scan({
        device: options.device, app: options.app, bundleId: options.bundleId, steps,
        proxy: proxyEndpoint(options.zapProxy), useSystemProxy: options.systemProxy, networkService: options.networkService,
        installCertificate: options.installCertificate, hosts: options.hosts,
        sessionName: `${ZAP_SESSION_PREFIX}${now.toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)}`,
        active: options.active,
      }, { baseUrl: options.zapUrl, apiKey: deps.zapApiKey() });
      const findings = result.findings.map(toReportFinding);
      const comparison = baseline ? compareWithBaseline(findings, baseline) : undefined;
      const report: MobileScanReport = {
        tool: 'web-security-hub mobile-scan', generatedAt: now.toISOString(), device: result.device, app: options.bundleId ?? options.app ?? '',
        zapVersion: result.zapVersion, steps: result.stepCount, hostsInScope: options.hosts, observedHosts: result.observedHosts,
        passiveScanComplete: result.passiveScanComplete, activeScans: result.activeScans, summary: result.summary, findings,
        baseline: comparison && { added: comparison.added.length, resolved: comparison.resolved.length, unchanged: comparison.unchanged },
      };
      const writers: Record<OutputKind, () => string> = { json: () => JSON.stringify(report, null, 2) + '\n', markdown: () => renderMobileMarkdown(report, comparison) };
      for (const [kind, file] of Object.entries(options.outputs) as Array<[OutputKind, string]>) deps.writeFile(file, writers[kind]());
      const counts = SEVERITY_ORDER.map((severity) => `${severity} ${result.summary[severity] ?? 0}`).join(', ');
      deps.stdout(`${report.app}: ${result.observedHosts.length} hosts observed, ${findings.length} findings (${counts}).`);
      if (!result.passiveScanComplete) deps.stdout('ZAP passive scan did not finish in time; results may be incomplete.');
      if (comparison) deps.stdout(`Compared with the baseline: ${comparison.added.length} new, ${comparison.resolved.length} resolved.`);
      const gated = options.failOnNewOnly && comparison ? summarizeFindings(comparison.added) : result.summary;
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
