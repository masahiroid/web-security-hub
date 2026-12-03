/** OWASP Top 10 (2021) references and the finding shape shared by static, dynamic and ZAP results. */

export interface OwaspReference {
  readonly name: string;
  readonly url: string;
}

export const OWASP = {
  UNMAPPED: { name: 'OWASP 分類は要確認', url: 'https://owasp.org/Top10/' },
  A01: { name: 'Broken Access Control', url: 'https://owasp.org/Top10/A01_2021-Broken_Access_Control/' },
  A02: { name: 'Cryptographic Failures', url: 'https://owasp.org/Top10/A02_2021-Cryptographic_Failures/' },
  A03: { name: 'Injection', url: 'https://owasp.org/Top10/A03_2021-Injection/' },
  A05: { name: 'Security Misconfiguration', url: 'https://owasp.org/Top10/A05_2021-Security_Misconfiguration/' },
  A06: { name: 'Vulnerable and Outdated Components', url: 'https://owasp.org/Top10/A06_2021-Vulnerable_and_Outdated_Components/' },
  A07: { name: 'Identification and Authentication Failures', url: 'https://owasp.org/Top10/A07_2021-Identification_and_Authentication_Failures/' },
  A09: { name: 'Security Logging and Monitoring Failures', url: 'https://owasp.org/Top10/A09_2021-Security_Logging_and_Monitoring_Failures/' },
} as const satisfies Record<string, OwaspReference>;

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export interface FindingInput {
  id: string;
  title?: string | undefined;
  severity?: string | undefined;
  owasp: string;
  location?: string | undefined;
  evidence?: string | undefined;
  remediation?: string | undefined;
  [extra: string]: unknown;
}

export interface Finding {
  id: string;
  title: string | undefined;
  severity: string | undefined;
  owasp: { id: string; name?: string; url?: string };
  location: string | undefined;
  evidence: string | undefined;
  remediation: string | undefined;
  [extra: string]: unknown;
}

export type SeveritySummary = Record<string, number>;

function owaspReference(id: string): OwaspReference | undefined {
  return Object.hasOwn(OWASP, id) ? (OWASP as Record<string, OwaspReference>)[id] : undefined;
}

export function finding({ id, title, severity, owasp, location, evidence, remediation, ...extra }: FindingInput): Finding {
  return { id, title, severity, owasp: { id: owasp, ...owaspReference(owasp) }, location, evidence, remediation, ...extra };
}

/** Counts findings per severity; unknown severities get their own bucket. */
export function summarizeFindings(findings: readonly { severity?: unknown }[]): SeveritySummary {
  const out: SeveritySummary = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const item of findings) {
    const key = String(item.severity);
    out[key] = (out[key] || 0) + 1;
  }
  return out;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
