import { isRecord } from '../../../../security/typed/owasp';
import { ZapClient, ZAP_REQUEST_TIMEOUT_MS } from '../../../../security/typed/zapClient';
import type { ZapPort } from '../mobileScanService';

/** ZAP API operations for the mobile scan, on top of the shared ZapClient. */

const ZAP_PAGE_SIZE = '9999';
const ROOT_CERT_PATH = '/OTHER/core/other/rootcert/';
const PEM_HEADER = '-----BEGIN CERTIFICATE-----';

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

/** ZAP serves its root CA as PEM; wrap DER bytes in PEM if a build returns those instead. */
export function toPem(bytes: Uint8Array): string {
  const text = Buffer.from(bytes).toString('latin1');
  if (text.includes(PEM_HEADER)) return text.slice(text.indexOf(PEM_HEADER));
  const body = Buffer.from(bytes).toString('base64').replace(/(.{64})/g, '$1\n').trim();
  return `${PEM_HEADER}\n${body}\n-----END CERTIFICATE-----\n`;
}

export function createZapMobile(client: ZapClient): ZapPort {
  return {
    async version() {
      return String((await client.version())['version'] ?? 'unknown');
    },
    async newSession(name) {
      await client.get('/JSON/core/action/newSession/', { name, overwrite: 'true' });
    },
    async rootCertificatePem() {
      const url = new URL(ROOT_CERT_PATH, `${client.baseUrl}/`);
      if (client.apiKey) url.searchParams.set('apikey', client.apiKey);
      const response = await fetch(url, { signal: AbortSignal.timeout(ZAP_REQUEST_TIMEOUT_MS) });
      if (!response.ok) throw new Error(`ZAP のルート証明書を取得できませんでした: HTTP ${response.status}`);
      return toPem(new Uint8Array(await response.arrayBuffer()));
    },
    async recordsToScan() {
      const data = await client.get('/JSON/pscan/view/recordsToScan/');
      return Number(data['recordsToScan'] ?? 0) || 0;
    },
    async hosts() {
      return strings((await client.get('/JSON/core/view/hosts/'))['hosts']);
    },
    async sites() {
      return strings((await client.get('/JSON/core/view/sites/'))['sites']);
    },
    async activeScan(siteUrl, timeoutMs, log) {
      const scanId = await client.startActiveScan(siteUrl);
      const { completed } = await client.waitForScan(String(scanId), { timeoutMs, onProgress: log });
      return completed;
    },
    async alerts() {
      const data = await client.get('/JSON/core/view/alerts/', { start: '0', count: ZAP_PAGE_SIZE });
      const alerts = data['alerts'];
      return Array.isArray(alerts) ? alerts.filter(isRecord) : [];
    },
  };
}
