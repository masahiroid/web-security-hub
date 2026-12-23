import type { Browser, Page } from 'playwright';
import { isRecord, summarizeFindings, type Finding } from './owasp';
import { ZapClient, zapAlertsToFindings } from './zapClient';
import { clamp, crawl, type CrawlScenario } from './dynamic/browserCrawler';
import { createRequestCollector } from './dynamic/requestCollector';
import { analyzeDocument, analyzeResponse, analyzeSafeActiveNotice } from './dynamic/passiveAnalyzer';

/** Application facade: orchestrates browser discovery, analyses, and optional ZAP scan. */

export const DEFAULT_MAX_PAGES = 20;
export const DEFAULT_MAX_DEPTH = 2;
/** Bounds of the ZAP active-scan wait chosen by the caller. */
export const ZAP_WAIT_MIN_MS = 60_000;
export const ZAP_WAIT_MAX_MS = 30 * 60_000;
export const ZAP_WAIT_DEFAULT_MS = 20 * 60_000;
const SCANNABLE_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:']);

export interface DynamicScannerDeps {
  launchBrowser(): Promise<Browser>;
  runScenario(page: Page, targetUrl: string, scenario: unknown, onProgress: (line: string) => void): Promise<unknown>;
}

export interface DynamicScanOptions {
  targetUrl: string;
  maxPages?: unknown;
  maxDepth?: unknown;
  allowActiveScan?: unknown;
  scenario?: unknown;
  zap?: unknown;
  onProgress?: ((line: string) => void) | undefined;
}

type ZapInfo = Record<string, unknown>;

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

async function collectZapFindings({ zapClient, targetUrl, allowActiveScan, maxWaitMs, onProgress, zapInfo }: { zapClient: ZapClient; targetUrl: string; allowActiveScan: boolean; maxWaitMs: unknown; onProgress: (line: string) => void; zapInfo: ZapInfo | undefined }): Promise<{ findings: Finding[]; zapInfo: ZapInfo | undefined }> {
  if (allowActiveScan) {
    const scanId = await zapClient.startActiveScan(targetUrl);
    const scan = await zapClient.waitForScan(String(scanId), { timeoutMs: clamp(maxWaitMs, ZAP_WAIT_MIN_MS, ZAP_WAIT_MAX_MS, ZAP_WAIT_DEFAULT_MS), onProgress });
    const requestsSent = await zapClient.activeScanRequestCount(String(scanId));
    onProgress(`ZAP active scan: ${requestsSent} requests sent`);
    return { findings: zapAlertsToFindings(await zapClient.alerts(targetUrl)), zapInfo: { ...zapInfo, activeScan: true, scanId, ...scan, requestsSent } };
  }
  return { findings: zapAlertsToFindings(await zapClient.alerts(targetUrl)), zapInfo };
}

export function createDynamicScanner(deps: DynamicScannerDeps) {
  async function scanDynamic({ targetUrl, maxPages = DEFAULT_MAX_PAGES, maxDepth = DEFAULT_MAX_DEPTH, allowActiveScan = false, scenario, zap, onProgress = () => {} }: DynamicScanOptions) {
    const target = new URL(targetUrl);
    if (!SCANNABLE_PROTOCOLS.has(target.protocol)) throw new Error('http(s) URL を指定してください');
    const zapOptions = isRecord(zap) ? zap : undefined;
    const zapClient = zapOptions?.['enabled'] ? new ZapClient({ baseUrl: optionalString(zapOptions['baseUrl']), apiKey: optionalString(zapOptions['apiKey']) }) : undefined;
    let zapInfo: ZapInfo | undefined;
    if (zapClient) {
      const version = await zapClient.version();
      zapInfo = { baseUrl: zapClient.baseUrl, version: version['version'], activeScan: false };
      onProgress(`ZAP 接続: ${String(version['version'])}`);
    }
    const proxyUrl = zapOptions?.['enabled'] ? optionalString(zapOptions['proxyUrl']) : undefined;
    const browser = await deps.launchBrowser();
    const context = await browser.newContext({ ignoreHTTPSErrors: false, ...(proxyUrl ? { proxy: { server: proxyUrl } } : {}) });
    const collector = createRequestCollector(target.origin);
    const crawlScenario: CrawlScenario = { ...(isRecord(scenario) ? scenario : {}), run: (page, url, value, progress) => deps.runScenario(page, url, value, progress) };
    const active = Boolean(allowActiveScan);
    let discovery: { pages: unknown[]; findings: Finding[] };
    try {
      discovery = await crawl({
        context, targetUrl, maxPages, maxDepth, collector, scenario: crawlScenario, onProgress,
        analyzePage: async ({ page, url, headers }) => [...analyzeResponse({ url, headers }), ...await analyzeDocument(page, url), ...(active ? await analyzeSafeActiveNotice(page, url) : [])],
      });
    } finally {
      await context.close();
      await browser.close();
    }
    const zapResult = zapClient ? await collectZapFindings({ zapClient, targetUrl, allowActiveScan: active, maxWaitMs: zapOptions?.['maxWaitMs'], onProgress, zapInfo }) : { findings: [], zapInfo };
    const findings = [...discovery.findings, ...zapResult.findings];
    return { mode: zapClient && active ? 'zap-active' : active ? 'safe-active' : 'passive', targetUrl, scannedAt: new Date().toISOString(), pages: discovery.pages, requests: collector.requests, zap: zapResult.zapInfo, findings, summary: summarizeFindings(findings) };
  }
  return { scanDynamic };
}
