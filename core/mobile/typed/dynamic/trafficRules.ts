import { finding, type Finding } from '../../../security/typed/owasp';
import { MASVS } from '../ipa/ipaRules';

/** Pure rules about what the proxy did and did not see while the app ran. */

export interface TrafficObservation {
  /** Hosts ZAP recorded requests for during this run. */
  readonly observedHosts: readonly string[];
  /** Hosts the tester expects the app to contact (--expect-host). */
  readonly expectedHosts: readonly string[];
}

function hostOf(value: string): string {
  const trimmed = value.trim().toLowerCase();
  try { return new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`).hostname; } catch { return trimmed; }
}

/** Normalise "https://api.example.jp:443/x" and "api.example.jp" to "api.example.jp". */
export function normaliseHosts(values: readonly string[]): string[] {
  return [...new Set(values.map(hostOf).filter(Boolean))].sort();
}

export function trafficFindings(observation: TrafficObservation): Finding[] {
  const observed = new Set(normaliseHosts(observation.observedHosts));
  const out: Finding[] = [];
  if (!observed.size) {
    out.push(finding({
      id: 'MOBILE-NO-TRAFFIC', title: 'アプリの通信を観測できませんでした', severity: 'info', owasp: 'UNMAPPED', location: 'proxy',
      evidence: 'シナリオの実行中、ZAP は通信を 1 件も記録しませんでした。',
      remediation: 'Mac のプロキシが ZAP を向いているか（--system-proxy）、シナリオが通信する画面まで進んでいるかを確認してください。すべての通信が証明書ピンニングで遮断された場合もこうなります。',
      masvs: MASVS.NETWORK,
    }));
  }
  for (const host of normaliseHosts(observation.expectedHosts)) {
    if (observed.has(host)) continue;
    out.push(finding({
      id: 'MOBILE-HOST-NOT-OBSERVED', title: '想定した接続先の通信を検査できませんでした', severity: 'info', owasp: 'UNMAPPED', location: host,
      evidence: `${host} への通信を ZAP で観測できませんでした。証明書ピンニングで ZAP の証明書が拒否されたか、シナリオがその通信を発生させていません。`,
      remediation: 'ピンニングが設計どおりなら問題ありません。この接続先の API は、ピンニングを外した検査用ビルドで検査するか、dynamic-scan で API を直接検査してください。',
      masvs: MASVS.NETWORK,
    }));
  }
  return out;
}
