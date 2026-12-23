import { finding, isRecord, type Finding } from './owasp';

/** Minimal, dependency-free client for a ZAP daemon's JSON API. */

export const DEFAULT_ZAP_BASE_URL = 'http://127.0.0.1:8090';
/** Per-request limit for one ZAP API call. */
export const ZAP_REQUEST_TIMEOUT_MS = 15_000;
/** Default wait for an active scan to reach 100%. */
export const DEFAULT_SCAN_WAIT_MS = 20 * 60_000;
const SCAN_POLL_INTERVAL_MS = 2_000;
const SCAN_COMPLETE_PERCENT = 100;
/** ZAP paging: alerts/messages are read in one page of at most this many entries. */
const ZAP_PAGE_SIZE = '9999';
const EVIDENCE_MAX_CHARS = 2000;
const CASE_ID_HEADER = /^X-Web-Security-Case-Id:\s*(.+)$/im;
const REQUEST_LINE = /^[A-Z]+\s+(\S+)/m;

export interface ZapClientOptions {
  baseUrl?: string | undefined;
  apiKey?: string | undefined;
}

export interface ZapScanProgress {
  readonly completed: boolean;
  readonly progress: number;
}

export interface WaitOptions {
  timeoutMs?: number | undefined;
  onProgress?: ((line: string) => void) | undefined;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export class ZapClient {
  readonly baseUrl: string;
  readonly apiKey: string;

  constructor({ baseUrl = DEFAULT_ZAP_BASE_URL, apiKey = '' }: ZapClientOptions = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.apiKey = apiKey;
  }

  async version(): Promise<Record<string, unknown>> {
    return this.get('/JSON/core/view/version/');
  }

  /**
   * Active-scan the target URL and everything below it (recurse). inScopeOnly stays false: this client
   * defines no ZAP context, and with inScopeOnly=true ZAP finds nothing in scope and sends no requests.
   */
  async startActiveScan(targetUrl: string): Promise<unknown> {
    const data = await this.get('/JSON/ascan/action/scan/', { url: targetUrl, recurse: 'true', inScopeOnly: 'false' });
    return data['scan'];
  }

  /** Number of requests an active scan has sent so far; 0 after completion means nothing was tested. */
  async activeScanRequestCount(scanId: string): Promise<number> {
    return list((await this.get('/JSON/ascan/view/messagesIds/', { scanId }))['messagesIds']).length;
  }

  async status(scanId: string): Promise<number> {
    const data = await this.get('/JSON/ascan/view/status/', { scanId });
    return Number(data['status'] || 0);
  }

  async alerts(targetUrl: string): Promise<unknown[]> {
    const data = await this.get('/JSON/core/view/alerts/', { baseurl: targetUrl, start: '0', count: ZAP_PAGE_SIZE });
    return list(data['alerts']);
  }

  async messages(targetUrl: string): Promise<unknown[]> {
    const data = await this.get('/JSON/core/view/messages/', { baseurl: targetUrl, start: '0', count: ZAP_PAGE_SIZE });
    return list(data['messages']);
  }

  async waitForScan(scanId: string, { timeoutMs = DEFAULT_SCAN_WAIT_MS, onProgress = () => {} }: WaitOptions = {}): Promise<ZapScanProgress> {
    const until = Date.now() + timeoutMs;
    let progress = 0;
    while (Date.now() < until) {
      progress = await this.status(scanId);
      onProgress(`ZAP active scan: ${progress}%`);
      if (progress >= SCAN_COMPLETE_PERCENT) return { completed: true, progress };
      await new Promise((resolve) => setTimeout(resolve, SCAN_POLL_INTERVAL_MS));
    }
    return { completed: false, progress };
  }

  async get(path: string, params: Record<string, string> = {}): Promise<Record<string, unknown>> {
    const url = new URL(path, `${this.baseUrl}/`);
    for (const [key, value] of Object.entries({ ...params, ...(this.apiKey ? { apikey: this.apiKey } : {}) })) url.searchParams.set(key, value);
    const response = await fetch(url, { signal: AbortSignal.timeout(ZAP_REQUEST_TIMEOUT_MS) });
    const parsed: unknown = await response.json().catch(() => ({}));
    const data = isRecord(parsed) ? parsed : {};
    if (!response.ok || data['code']) throw new Error(String(data['detail'] || data['message'] || `ZAP API error: ${response.status}`));
    return data;
  }
}

function severity(risk: unknown): string {
  const n = Number(risk);
  return n >= 3 ? 'high' : n === 2 ? 'medium' : n === 1 ? 'low' : 'info';
}

function text(value: unknown, fallback: string): string {
  return value ? String(value) : fallback;
}

export function zapAlertsToFindings(alerts: readonly unknown[]): Finding[] {
  return alerts.map((raw) => {
    const a = isRecord(raw) ? raw : {};
    return finding({
      id: `ZAP-${text(a['pluginId'], 'ALERT')}`,
      title: text(a['alert'], 'ZAP Alert'),
      severity: severity(a['riskcode'] || a['risk']),
      // ZAP reports CWE/WASC, not a guaranteed single Top 10 category. Do not invent one.
      owasp: 'UNMAPPED',
      location: text(a['url'], ''),
      evidence: [a['description'], a['evidence'], a['other']].filter(Boolean).join(' ').slice(0, EVIDENCE_MAX_CHARS),
      remediation: text(a['solution'], 'ZAP の Alert 詳細と検出根拠を確認してください。'),
      source: 'ZAP',
      confidence: text(a['confidence'], ''),
      cweId: text(a['cweid'], ''),
      wascId: text(a['wascid'], ''),
      reference: text(a['reference'], ''),
    });
  });
}

function normalizeAlertUrl(value: string): string {
  try {
    const u = new URL(value);
    u.hash = '';
    return u.toString();
  } catch {
    return value;
  }
}

/** Attaches the test-case IDs whose proxied requests ZAP recorded for each alert URL. */
export function mapCasesToAlerts(alerts: readonly unknown[], messages: readonly unknown[]): Array<Finding & { testCaseIds: string[] }> {
  const casesByUrl = new Map<string, Set<string>>();
  for (const message of messages) {
    const header = isRecord(message) ? message['requestHeader'] : undefined;
    if (typeof header !== 'string') continue;
    const id = CASE_ID_HEADER.exec(header)?.[1]?.trim();
    const url = REQUEST_LINE.exec(header)?.[1];
    if (!id || !url) continue;
    const key = normalizeAlertUrl(url);
    const ids = casesByUrl.get(key) ?? new Set<string>();
    ids.add(id);
    casesByUrl.set(key, ids);
  }
  return zapAlertsToFindings(alerts).map((alert) => ({ ...alert, testCaseIds: Array.from(casesByUrl.get(normalizeAlertUrl(String(alert.location))) || []) }));
}
