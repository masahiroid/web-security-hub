import type { Finding, SeveritySummary } from '../../../security/typed/owasp';
import type { IpaAppInfo, IpaScanResult } from './ipaInspector';

/** Report documents for an IPA scan: JSON, Markdown, HTML and SARIF. Pure string builders. */

const SARIF_SCHEMA = 'https://json.schemastore.org/sarif-2.1.0.json';
const TOOL_NAME = 'Web Security Hub IPA Scan';
const TOOL_INFORMATION_URI = 'https://github.com/antennefrance/web-security-hub';

export interface IpaReport {
  readonly runId: string;
  readonly generatedAt: string;
  /** IPA file name as given on the command line (base name only). */
  readonly ipa: string;
  readonly app: IpaAppInfo;
  readonly entitlementsSource: IpaScanResult['entitlementsSource'];
  readonly filesInArchive: number;
  readonly filesInspected: number;
  readonly filesSkipped: number;
  readonly summary: SeveritySummary;
  readonly findings: readonly Finding[];
}

export function createIpaRunId(now: Date): string {
  return `ipa-${now.toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)}`;
}

function masvsOf(item: Finding): { id: string; url: string } | undefined {
  const value = item.masvs;
  if (typeof value !== 'object' || value === null) return undefined;
  const { id, url } = value as Record<string, unknown>;
  return typeof id === 'string' && typeof url === 'string' ? { id, url } : undefined;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ?? character);
}

function escapeMarkdown(value: unknown): string {
  return String(value ?? '').replace(/\\/g, '\\\\').replace(/([`*_[\]<>|])/g, '\\$1');
}

function appLine(app: IpaAppInfo): string {
  return [app.name, app.bundleId, app.version && `version ${app.version}${app.build ? ` (${app.build})` : ''}`, app.minimumOS && `iOS ${app.minimumOS}+`].filter(Boolean).join(' · ');
}

const ENTITLEMENT_SOURCE_TEXT: Readonly<Record<IpaReport['entitlementsSource'], string>> = {
  signature: 'code signature',
  provisioning: 'provisioning profile (signature had none)',
  none: 'not found',
};

export function renderIpaMarkdown(report: IpaReport): string {
  const lines = [
    '# Web Security Hub — iOS App (IPA) Report', '',
    `- Run: \`${report.runId}\``,
    `- Generated: ${report.generatedAt}`,
    `- IPA: \`${escapeMarkdown(report.ipa)}\``,
    `- App: ${escapeMarkdown(appLine(report.app))}`,
    `- Entitlements read from: ${ENTITLEMENT_SOURCE_TEXT[report.entitlementsSource]}`,
    `- Files: ${report.filesInArchive} in archive, ${report.filesInspected} inspected${report.filesSkipped ? `, ${report.filesSkipped} too large to inspect` : ''}`,
    `- Findings: ${report.findings.length}`, '',
    '## Summary', '', '| Severity | Count |', '|---|---:|',
    ...Object.entries(report.summary).map(([severity, count]) => `| ${severity} | ${count} |`), '',
    '## Findings', '',
  ];
  for (const item of report.findings) {
    const masvs = masvsOf(item);
    lines.push(
      `### ${String(item.severity).toUpperCase()} — ${escapeMarkdown(item.title)}`, '',
      `- Rule: \`${item.id}\``,
      `- MASVS: ${masvs ? `[${masvs.id}](${masvs.url})` : '—'}`,
      `- OWASP: ${item.owasp.id} — ${item.owasp.name ?? ''}`,
      `- Location: \`${escapeMarkdown(item.location)}\``,
      `- Evidence: ${escapeMarkdown(item.evidence)}`,
      `- Remediation: ${escapeMarkdown(item.remediation)}`, '',
    );
  }
  if (!report.findings.length) lines.push('No findings were reported.', '');
  lines.push('A scan that finds nothing does not prove the app is safe. Network behaviour is checked separately by the dynamic scan.', '');
  return lines.join('\n');
}

export function renderIpaHtml(report: IpaReport): string {
  const summary = Object.entries(report.summary).map(([severity, count]) => `<span class="severity ${escapeHtml(severity)}">${escapeHtml(severity)} ${count}</span>`).join(' ');
  const rows = report.findings.map((item) => {
    const masvs = masvsOf(item);
    return `<tr><td><span class="severity ${escapeHtml(item.severity)}">${escapeHtml(item.severity)}</span></td><td><code>${escapeHtml(item.id)}</code><br>${escapeHtml(item.title)}</td><td>${masvs ? `<a href="${escapeHtml(masvs.url)}">${escapeHtml(masvs.id)}</a>` : '—'}<br><small>${escapeHtml(item.owasp.id)} ${escapeHtml(item.owasp.name ?? '')}</small></td><td><code>${escapeHtml(item.location)}</code></td><td>${escapeHtml(item.evidence)}<hr><strong>Remediation</strong><br>${escapeHtml(item.remediation)}</td></tr>`;
  }).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>iOS App Report ${escapeHtml(report.runId)}</title><style>body{font-family:system-ui,sans-serif;line-height:1.5;color:#1b2a2e;margin:2rem;max-width:1200px}code{font-family:ui-monospace,monospace;word-break:break-all}.meta{color:#57676b}.severity{display:inline-block;background:#68777d;color:#fff;border-radius:99px;padding:.1rem .5rem;font-size:.75rem;font-weight:700;text-transform:uppercase}.severity.critical,.severity.high{background:#b43030}.severity.medium{background:#bd7424}.severity.low{background:#547f9c}table{border-collapse:collapse;width:100%;margin-top:1rem}th,td{border:1px solid #d9d6cb;padding:.65rem;text-align:left;vertical-align:top}th{background:#e1ece8}hr{border:0;border-top:1px solid #d9d6cb;margin:.5rem 0}small{color:#57676b}</style></head><body><h1>iOS App (IPA) Report</h1><p class="meta">Run <code>${escapeHtml(report.runId)}</code> · ${escapeHtml(report.generatedAt)} · ${report.filesInArchive} files in archive, ${report.filesInspected} inspected · ${report.findings.length} findings</p><p class="meta"><code>${escapeHtml(report.ipa)}</code> · ${escapeHtml(appLine(report.app))}</p><p>${summary}</p>${report.findings.length ? `<table><thead><tr><th>Severity</th><th>Rule</th><th>MASVS / OWASP</th><th>Location</th><th>Evidence / remediation</th></tr></thead><tbody>${rows}</tbody></table>` : '<p>No findings were reported.</p>'}<p class="meta">A scan that finds nothing does not prove the app is safe.</p></body></html>`;
}

function sarifLevel(severity: string | undefined): 'error' | 'warning' | 'note' {
  if (severity === 'critical' || severity === 'high') return 'error';
  if (severity === 'medium') return 'warning';
  return 'note';
}

export function renderIpaSarif(report: IpaReport): object {
  const seen = new Map<string, Finding>();
  for (const item of report.findings) if (!seen.has(item.id)) seen.set(item.id, item);
  const rules = [...seen.values()].map((item) => {
    const masvs = masvsOf(item);
    return { id: item.id, name: item.title ?? item.id, shortDescription: { text: item.title ?? item.id }, help: { text: item.remediation ?? '' }, ...(masvs ? { helpUri: masvs.url } : {}), properties: { owasp: item.owasp.id, ...(masvs ? { masvs: masvs.id } : {}) } };
  });
  return {
    $schema: SARIF_SCHEMA,
    version: '2.1.0',
    runs: [{
      tool: { driver: { name: TOOL_NAME, informationUri: TOOL_INFORMATION_URI, rules } },
      results: report.findings.map((item) => ({
        ruleId: item.id,
        level: sarifLevel(item.severity),
        message: { text: `${item.evidence ?? ''} Remediation: ${item.remediation ?? ''}` },
        locations: [{ physicalLocation: { artifactLocation: { uri: `${encodeURIComponent(report.ipa)}/${String(item.location ?? '').split(' ')[0]?.split('/').map(encodeURIComponent).join('/') ?? ''}` } } }],
      })),
    }],
  };
}
