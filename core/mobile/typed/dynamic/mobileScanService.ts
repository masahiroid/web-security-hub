import { summarizeFindings, type Finding, type SeveritySummary } from '../../../security/typed/owasp';
import { zapAlertsToFindings } from '../../../security/typed/zapClient';
import { MASVS } from '../ipa/ipaRules';
import type { ProxyEndpoint } from './systemProxy';
import { normaliseHosts, trafficFindings } from './trafficRules';

/** Application service: run an app scenario on a simulator while ZAP records and passively scans its traffic. */

/** ZAP operations the scan needs (adapter: zapMobile). */
export interface ZapPort {
  version(): Promise<string>;
  newSession(name: string): Promise<void>;
  rootCertificatePem(): Promise<string>;
  /** Records still waiting for the passive scanner. */
  recordsToScan(): Promise<number>;
  hosts(): Promise<string[]>;
  /** Site roots ZAP recorded, such as "https://api.example.jp". */
  sites(): Promise<string[]>;
  /** Start an active scan of one site and wait for it; false when it did not finish in time. */
  activeScan(siteUrl: string, timeoutMs: number, log: (line: string) => void): Promise<boolean>;
  alerts(): Promise<unknown[]>;
}

export interface SimulatorPort {
  /** Resolve a booted simulator by name or UDID. */
  resolveBooted(device: string): Promise<{ udid: string; name: string; runtime: string }>;
  trustRootCertificate(udid: string, pem: string): Promise<void>;
}

/** Changes the host proxy; restore() puts back what was there. Never throws from restore(). */
export interface SystemProxyPort {
  pointAt(proxy: ProxyEndpoint, service: string | undefined): Promise<{ service: string; changed: boolean }>;
  restore(): Promise<string[]>;
}

export interface AppDriverPort {
  run(request: { deviceName: string; platformVersion: string; app?: string | undefined; bundleId?: string | undefined; steps: unknown }, log: (line: string) => void): Promise<{ stepCount: number }>;
}

export interface MobileScanSettings {
  /** How long to wait for ZAP's passive scanner queue to drain after the scenario. */
  readonly passiveDrainTimeoutMs: number;
  readonly passiveDrainPollMs: number;
  /** Longest wait for each site's active scan. */
  readonly activeScanTimeoutMs: number;
}

export const DEFAULT_MOBILE_SCAN_SETTINGS: MobileScanSettings = Object.freeze({
  passiveDrainTimeoutMs: 120_000,
  passiveDrainPollMs: 1_000,
  activeScanTimeoutMs: 20 * 60_000,
});

export interface MobileScanRequest {
  readonly device: string;
  readonly app?: string | undefined;
  readonly bundleId?: string | undefined;
  readonly steps: unknown;
  readonly proxy: ProxyEndpoint;
  readonly useSystemProxy: boolean;
  readonly networkService?: string | undefined;
  readonly installCertificate: boolean;
  /** Hosts in scope: only their alerts are reported, and each is expected to appear in the traffic. Empty means every host. */
  readonly hosts: readonly string[];
  readonly sessionName: string;
  /** Run ZAP active scan rules against in-scope sites the app contacted. Requires hosts. */
  readonly active: boolean;
}

export interface MobileScanResult {
  readonly device: { udid: string; name: string; runtime: string };
  readonly zapVersion: string;
  readonly stepCount: number;
  readonly observedHosts: readonly string[];
  readonly passiveScanComplete: boolean;
  /** Sites actively scanned, with whether each scan finished in time. */
  readonly activeScans: readonly { site: string; completed: boolean }[];
  readonly proxyRestore: readonly string[];
  readonly summary: SeveritySummary;
  readonly findings: readonly Finding[];
}

export interface MobileScanDeps {
  zap: ZapPort;
  simulator: SimulatorPort;
  systemProxy: SystemProxyPort;
  driver: AppDriverPort;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  log: (line: string) => void;
  settings?: MobileScanSettings;
}

/** True when a URL's host is one of the scope hosts or a subdomain of one. */
export function inScope(url: string, hosts: readonly string[]): boolean {
  if (!hosts.length) return true;
  let host: string;
  try { host = new URL(url).hostname.toLowerCase(); } catch { return false; }
  return hosts.some((scope) => host === scope || host.endsWith(`.${scope}`));
}

/** "17.2" from "com.apple.CoreSimulator.SimRuntime.iOS-17-2" or "iOS 17.2". */
export function platformVersionOf(runtime: string): string {
  return /(\d+)[.-](\d+)(?:[.-](\d+))?\s*$/.exec(runtime)?.slice(1).filter(Boolean).join('.') ?? '';
}

function withMasvs(items: Finding[]): Finding[] {
  return items.map((item) => ({ ...item, masvs: item.masvs ?? { id: MASVS.NETWORK.id, url: MASVS.NETWORK.url } }));
}

export class ActiveScanScopeError extends Error {}

export async function runMobileScan(request: MobileScanRequest, deps: MobileScanDeps): Promise<MobileScanResult> {
  const settings = deps.settings ?? DEFAULT_MOBILE_SCAN_SETTINGS;
  // Simulator traffic includes the system's own services: never attack hosts nobody put in scope.
  if (request.active && !request.hosts.length) throw new ActiveScanScopeError('Active Scan には --host で対象のサーバーを指定してください');
  const zapVersion = await deps.zap.version();
  deps.log(`ZAP ${zapVersion} に接続しました`);
  const device = await deps.simulator.resolveBooted(request.device);
  deps.log(`シミュレータ: ${device.name} (${device.runtime})`);
  if (request.installCertificate) {
    await deps.simulator.trustRootCertificate(device.udid, await deps.zap.rootCertificatePem());
    deps.log('ZAP のルート証明書をシミュレータに信頼させました');
  }
  await deps.zap.newSession(request.sessionName);

  let proxyRestore: string[] = [];
  let stepCount = 0;
  try {
    if (request.useSystemProxy) {
      const { service, changed } = await deps.systemProxy.pointAt(request.proxy, request.networkService);
      deps.log(changed ? `Mac のプロキシ（${service}）を ZAP に向けました。終了時に元へ戻します` : `Mac のプロキシ（${service}）は既に ZAP を向いています`);
    }
    ({ stepCount } = await deps.driver.run({ deviceName: device.name, platformVersion: platformVersionOf(device.runtime), app: request.app, bundleId: request.bundleId, steps: request.steps }, deps.log));
  } finally {
    if (request.useSystemProxy) {
      proxyRestore = await deps.systemProxy.restore();
      for (const line of proxyRestore) deps.log(line);
    }
  }

  const until = deps.now() + settings.passiveDrainTimeoutMs;
  let remaining = await deps.zap.recordsToScan();
  while (remaining > 0 && deps.now() < until) {
    await deps.sleep(settings.passiveDrainPollMs);
    remaining = await deps.zap.recordsToScan();
  }
  const observedHosts = normaliseHosts(await deps.zap.hosts());
  const scope = normaliseHosts(request.hosts);
  const activeScans: { site: string; completed: boolean }[] = [];
  if (request.active) {
    for (const site of (await deps.zap.sites()).filter((url) => inScope(url, scope))) {
      deps.log(`Active Scan: ${site}`);
      activeScans.push({ site, completed: await deps.zap.activeScan(site, settings.activeScanTimeoutMs, deps.log) });
    }
  }
  const findings = [
    ...withMasvs(zapAlertsToFindings(await deps.zap.alerts())).filter((item) => inScope(String(item.location ?? ''), scope)),
    ...trafficFindings({ observedHosts, expectedHosts: scope }),
  ];
  return { device, zapVersion, stepCount, observedHosts, passiveScanComplete: remaining === 0, activeScans, proxyRestore, summary: summarizeFindings(findings), findings };
}
