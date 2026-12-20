import * as fs from 'node:fs';
import * as path from 'node:path';
import type { SeveritySummary } from './owasp';

/** Persists and renders static-analysis reports (JSON, Markdown, HTML, SARIF). */

const REPORT_URL_PREFIX = '/api/security/static-scans';
const TOOL_INFORMATION_URI = 'https://github.com/antennefrance/web-security-hub';
const SARIF_SCHEMA = 'https://json.schemastore.org/sarif-2.1.0.json';

export interface ReportFinding {
  id: string;
  title: string;
  severity: string;
  owasp?: { id?: string; name?: string } | undefined;
  location: string;
  evidence: string;
  remediation: string;
  [extra: string]: unknown;
}

export interface StaticReport {
  runId: string;
  generatedAt: string;
  sourceDir: string;
  filesScanned: number;
  summary: SeveritySummary;
  findings: readonly ReportFinding[];
}

export interface SastMetadataRenderer {
  html(item: unknown): string;
  markdown(item: unknown): string[];
  sarifMetadata(item: unknown): object;
  sarifLocation(item: unknown): object | null | undefined;
}

export interface StaticReportDeps {
  reportRoot: string;
  metadata: SastMetadataRenderer;
}

export function createRunId(now: Date = new Date()): string {
  return `sast-${now.toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)}`;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ?? character);
}

function sarifLevel(severity: string): string {
  if (severity === 'critical' || severity === 'high') return 'error';
  if (severity === 'medium') return 'warning';
  return 'note';
}

function sarifLocation(location: unknown) {
  const match = /^(.*):(\d+)$/.exec(String(location));
  return { physicalLocation: { artifactLocation: { uri: match ? match[1] : String(location) }, region: match ? { startLine: Number(match[2]) } : undefined } };
}

function uniqueRules(findings: readonly ReportFinding[]): ReportFinding[] {
  const seen = new Set<string>();
  return findings.filter((item) => !seen.has(item.id) && Boolean(seen.add(item.id)));
}

export function createStaticReportStore({ reportRoot, metadata }: StaticReportDeps) {
  function renderMarkdown(report: StaticReport): string {
    const lines = ['# Web Security Hub — Static Analysis Report', '', `- Run: \`${report.runId}\``, `- Generated: ${report.generatedAt}`, `- Source directory: \`${report.sourceDir}\``, `- Files scanned: ${report.filesScanned}`, `- Findings: ${report.findings.length}`, '', '## Summary', '', '| Severity | Count |', '|---|---:|', ...Object.entries(report.summary).map(([severity, count]) => `| ${severity} | ${count} |`), '', '## Findings', ''];
    for (const item of report.findings) lines.push(`### ${item.severity.toUpperCase()} — ${item.title}`, '', `- Rule: \`${item.id}\``, `- OWASP: ${item.owasp?.id || 'UNMAPPED'} — ${item.owasp?.name || ''}`, `- Location: \`${item.location}\``, `- Evidence: ${item.evidence}`, `- Remediation: ${item.remediation}`, '', ...metadata.markdown(item));
    if (!report.findings.length) lines.push('No findings were reported.', '');
    return lines.join('\n');
  }

  function renderHtml(report: StaticReport): string {
    const summary = Object.entries(report.summary).map(([severity, count]) => `<span class="severity ${escapeHtml(severity)}">${escapeHtml(severity)} ${count}</span>`).join(' ');
    const rows = report.findings.map((item) => `<tr><td><span class="severity ${escapeHtml(item.severity)}">${escapeHtml(item.severity)}</span></td><td><code>${escapeHtml(item.id)}</code><br>${escapeHtml(item.title)}</td><td>${escapeHtml(item.owasp?.id || 'UNMAPPED')}<br><small>${escapeHtml(item.owasp?.name || '')}</small></td><td><code>${escapeHtml(item.location)}</code></td><td>${escapeHtml(item.evidence)}<hr><strong>Remediation</strong><br>${escapeHtml(item.remediation)}${metadata.html(item)}</td></tr>`).join('');
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Static Analysis Report ${escapeHtml(report.runId)}</title><style>body{font-family:system-ui,sans-serif;line-height:1.5;color:#1b2a2e;margin:2rem;max-width:1200px}code{font-family:ui-monospace,monospace;word-break:break-all}.meta{color:#57676b}.severity{display:inline-block;background:#68777d;color:#fff;border-radius:99px;padding:.1rem .5rem;font-size:.75rem;font-weight:700;text-transform:uppercase}.severity.critical,.severity.high{background:#b43030}.severity.medium{background:#bd7424}.severity.low{background:#547f9c}table{border-collapse:collapse;width:100%;margin-top:1rem}th,td{border:1px solid #d9d6cb;padding:.65rem;text-align:left;vertical-align:top}th{background:#e1ece8}hr{border:0;border-top:1px solid #d9d6cb;margin:.5rem 0}small{color:#57676b}</style></head><body><h1>Static Analysis Report</h1><p class="meta">Run <code>${escapeHtml(report.runId)}</code> · ${escapeHtml(report.generatedAt)} · ${report.filesScanned} files scanned · ${report.findings.length} findings</p><p class="meta">Source directory: <code>${escapeHtml(report.sourceDir)}</code></p><p>${summary}</p>${report.findings.length ? `<table><thead><tr><th>Severity</th><th>Rule</th><th>OWASP</th><th>Location</th><th>Evidence / remediation</th></tr></thead><tbody>${rows}</tbody></table>` : '<p>No findings were reported.</p>'}</body></html>`;
  }

  function renderSarif(report: StaticReport) {
    const rules = uniqueRules(report.findings).map((item) => ({ id: item.id, name: item.title, shortDescription: { text: item.title }, help: { text: item.remediation }, properties: { owasp: item.owasp?.id || 'UNMAPPED' } }));
    return { $schema: SARIF_SCHEMA, version: '2.1.0', runs: [{ columnKind: 'utf16CodeUnits', tool: { driver: { name: 'Web Security Hub SAST', informationUri: TOOL_INFORMATION_URI, rules } }, results: report.findings.map((item) => ({ ruleId: item.id, level: sarifLevel(item.severity), message: { text: `${item.evidence} Remediation: ${item.remediation}` }, locations: [metadata.sarifLocation(item) || sarifLocation(item.location)], ...metadata.sarifMetadata(item) })) }] };
  }

  function createUniqueRunId(now: Date): string {
    const base = createRunId(now);
    let candidate = base;
    let index = 2;
    while (fs.existsSync(path.join(reportRoot, candidate))) candidate = `${base}-${index++}`;
    return candidate;
  }

  function persistStaticReport(scan: Omit<StaticReport, 'runId' | 'generatedAt'>, now: Date = new Date()) {
    const runId = createUniqueRunId(now);
    const runDir = path.join(reportRoot, runId);
    fs.mkdirSync(runDir, { recursive: true });
    const report: StaticReport = { runId, generatedAt: now.toISOString(), sourceDir: scan.sourceDir, filesScanned: scan.filesScanned, summary: scan.summary, findings: scan.findings };
    fs.writeFileSync(path.join(runDir, 'sast-result.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
    fs.writeFileSync(path.join(runDir, 'report.md'), renderMarkdown(report), 'utf8');
    fs.writeFileSync(path.join(runDir, 'report.html'), renderHtml(report), 'utf8');
    fs.writeFileSync(path.join(runDir, 'report.sarif'), JSON.stringify(renderSarif(report), null, 2) + '\n', 'utf8');
    const base = `${REPORT_URL_PREFIX}/${runId}`;
    return { runId, urls: { html: `${base}/report.html`, markdown: `${base}/report.md`, json: `${base}/sast-result.json`, sarif: `${base}/report.sarif` } };
  }

  return { REPORT_ROOT: reportRoot, persistStaticReport, renderMarkdown, renderHtml, renderSarif };
}
