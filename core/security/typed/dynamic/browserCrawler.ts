import type { BrowserContext, Page } from 'playwright';
import { finding, type Finding } from '../owasp';
import type { RequestCollector } from './requestCollector';

/** Same-origin breadth-first crawl that hands every landed page to a passive analyzer. */

export const MIN_PAGES = 1;
export const MAX_PAGES = 100;
export const DEFAULT_MAX_PAGES = 20;
const NAVIGATION_TIMEOUT_MS = 30_000;
const NETWORK_IDLE_TIMEOUT_MS = 3_000;
const ERROR_EVIDENCE_MAX_CHARS = 300;
const CRAWLABLE_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:']);

export interface CrawlScenario {
  steps?: { length?: number } | undefined;
  login?: { url?: unknown } | undefined;
  run(page: Page, targetUrl: string, scenario: CrawlScenario, onProgress: (line: string) => void): Promise<unknown>;
  [key: string]: unknown;
}

export interface CrawledPage {
  url: string;
  status: number;
  title: string;
}

export interface CrawlOptions {
  context: BrowserContext;
  targetUrl: string;
  maxPages: unknown;
  maxDepth: unknown;
  collector: RequestCollector;
  scenario?: CrawlScenario | undefined;
  analyzePage(input: { page: Page; url: string; headers: Record<string, string> }): Promise<Finding[]>;
  onProgress?: ((line: string) => void) | undefined;
}

export function normalizeUrl(url: string | URL): string {
  const parsed = new URL(url);
  parsed.hash = '';
  return parsed.toString();
}

export function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
}

function errorMessage(error: unknown): string {
  return String(error instanceof Error ? error.message : (error as { message?: unknown } | null | undefined)?.message);
}

export async function crawl({ context, targetUrl, maxPages, maxDepth, collector, scenario, analyzePage, onProgress = () => {} }: CrawlOptions): Promise<{ pages: CrawledPage[]; findings: Finding[] }> {
  const target = new URL(targetUrl);
  const findings: Finding[] = [];
  const pages: CrawledPage[] = [];
  const seen = new Set<string>();
  const queue: Array<{ url: string; depth: number }> = [{ url: normalizeUrl(targetUrl), depth: 0 }];
  if (scenario?.steps?.length || scenario?.login?.url) {
    const page = await context.newPage();
    collector.attach(page);
    await scenario.run(page, targetUrl, scenario, onProgress);
    queue.unshift({ url: normalizeUrl(page.url()), depth: 0 });
    await page.close();
  }
  const pageLimit = clamp(maxPages, MIN_PAGES, MAX_PAGES, DEFAULT_MAX_PAGES);
  while (queue.length && pages.length < pageLimit) {
    const next = queue.shift();
    if (!next) break;
    const { url, depth } = next;
    if (seen.has(url)) continue;
    seen.add(url);
    const page = await context.newPage();
    collector.attach(page);
    try {
      onProgress(`巡回中 (${pages.length + 1}/${String(maxPages)}): ${url}`);
      const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: NAVIGATION_TIMEOUT_MS });
      await page.waitForLoadState('networkidle', { timeout: NETWORK_IDLE_TIMEOUT_MS }).catch(() => {});
      const landed = normalizeUrl(page.url());
      pages.push({ url: landed, status: response?.status() || 0, title: await page.title().catch(() => '') });
      findings.push(...await analyzePage({ page, url: landed, headers: response?.headers() || {} }));
      if (depth < Number(maxDepth)) {
        const links = await page.locator('a[href]').evaluateAll((els) => els.map((a) => (a as HTMLAnchorElement).href));
        for (const href of links) {
          try {
            const link = new URL(href);
            if (link.origin === target.origin && CRAWLABLE_PROTOCOLS.has(link.protocol)) queue.push({ url: normalizeUrl(link), depth: depth + 1 });
          } catch {
            // Unparseable links are skipped.
          }
        }
      }
    } catch (error) {
      findings.push(finding({ id: 'DAST-NAVIGATION', title: 'ページへ到達できません', severity: 'info', owasp: 'A05', location: url, evidence: errorMessage(error).slice(0, ERROR_EVIDENCE_MAX_CHARS), remediation: '接続、TLS 証明書、認証およびスコープを確認してください。' }));
    } finally {
      await page.close().catch(() => {});
    }
  }
  return { pages, findings };
}
