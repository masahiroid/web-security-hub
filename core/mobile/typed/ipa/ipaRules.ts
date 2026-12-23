import { finding, type Finding } from '../../../security/typed/owasp';
import type { MachOFacts } from './machO';
import { isPlistDict, type PlistDict, type PlistValue } from './plist';

/** Pure rules that turn facts read from an IPA into findings with remediation. No I/O here. */

/** OWASP MASVS (v2) control groups. Findings cite the group; see the MASTG for the matching tests. */
export const MASVS = {
  STORAGE: { id: 'MASVS-STORAGE', url: 'https://mas.owasp.org/MASVS/05-MASVS-STORAGE/' },
  CRYPTO: { id: 'MASVS-CRYPTO', url: 'https://mas.owasp.org/MASVS/06-MASVS-CRYPTO/' },
  NETWORK: { id: 'MASVS-NETWORK', url: 'https://mas.owasp.org/MASVS/08-MASVS-NETWORK/' },
  PLATFORM: { id: 'MASVS-PLATFORM', url: 'https://mas.owasp.org/MASVS/09-MASVS-PLATFORM/' },
  CODE: { id: 'MASVS-CODE', url: 'https://mas.owasp.org/MASVS/10-MASVS-CODE/' },
  RESILIENCE: { id: 'MASVS-RESILIENCE', url: 'https://mas.owasp.org/MASVS/11-MASVS-RESILIENCE/' },
} as const;
type MasvsReference = (typeof MASVS)[keyof typeof MASVS];

export type TextScope = 'app' | 'framework';

export interface IpaText {
  /** Path inside the IPA. */
  readonly path: string;
  /** Own code and resources ("app") or bundled third-party frameworks ("framework"). */
  readonly scope: TextScope;
  /** File content decoded as latin1 so binary files keep one character per byte. */
  readonly content: string;
}

export interface IpaFacts {
  readonly appPath: string;
  readonly infoPlistPath: string;
  readonly infoPlist: PlistDict;
  readonly entitlements: PlistDict | undefined;
  readonly entitlementsPath: string;
  readonly binaryPath: string;
  readonly binary: MachOFacts | undefined;
  readonly files: readonly { readonly path: string; readonly size: number }[];
  readonly texts: readonly IpaText[];
}

export interface IpaRuleOptions {
  readonly maxEvidenceSamples: number;
}

/** Explicit detection vectors for credentials that must never ship inside an app. */
const SECRET_PATTERNS: readonly { id: string; title: string; severity: string; pattern: RegExp; remediation: string }[] = [
  { id: 'IPA-SECRET-PRIVATE-KEY', title: '秘密鍵が同梱されています', severity: 'critical', pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/g, remediation: '秘密鍵をアプリから削除し、漏えいしたものとして鍵を失効・再発行してください。署名や暗号化はサーバー側で行ってください。' },
  { id: 'IPA-SECRET-AWS-KEY', title: 'AWS アクセスキー ID が埋め込まれています', severity: 'high', pattern: /\bAKIA[0-9A-Z]{16}\b/g, remediation: 'キーを無効化し、アプリからは Cognito などの一時認証情報を使ってください。長期キーをアプリに含めないでください。' },
  { id: 'IPA-SECRET-STRIPE-LIVE', title: 'Stripe の本番シークレットキーが埋め込まれています', severity: 'critical', pattern: /\b[sr]k_live_[0-9A-Za-z]{16,}\b/g, remediation: 'キーをすぐにロールし、決済処理はサーバー経由にしてください。アプリには公開可能キー（pk_）だけを含めてください。' },
  { id: 'IPA-SECRET-SLACK-TOKEN', title: 'Slack トークンが埋め込まれています', severity: 'high', pattern: /\bxox[abprs]-[0-9A-Za-z-]{10,}\b/g, remediation: 'トークンを失効させ、通知はサーバー側から送ってください。' },
  { id: 'IPA-SECRET-GITHUB-TOKEN', title: 'GitHub トークンが埋め込まれています', severity: 'high', pattern: /\bgh[pousr]_[0-9A-Za-z]{36}\b/g, remediation: 'トークンを失効させ、アプリから GitHub API を直接呼ばない設計にしてください。' },
  { id: 'IPA-SECRET-GOOGLE-API-KEY', title: 'Google API キーが埋め込まれています', severity: 'low', pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g, remediation: 'Firebase など公開前提のキーでも、Google Cloud コンソールで iOS バンドル ID と使用 API を制限してください。制限のないキーは再発行してください。' },
];

const HTTP_URL = /\bhttp:\/\/[\x21-\x7e]{3,200}/g;
const ANY_URL = /\bhttps?:\/\/([A-Za-z0-9.-]{1,253})(?::[0-9]{1,5})?(?=[/?#"'\s\x00]|$)/g;
/**
 * Hosts whose plain-HTTP URLs are identifiers (XML namespaces, DTDs), loopback, or certificate
 * revocation and issuer endpoints (OCSP/CRL/AIA are served over HTTP by design and appear in code signatures).
 */
const HTTP_IDENTIFIER_HOSTS = /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|(?:ocsp|crl|certs)\d*\.[a-z0-9.-]+|www\.apple\.com|www\.w3\.org|ns\.adobe\.com|purl\.org|xml\.apache\.org|schemas\.[a-z0-9.-]+|[a-z0-9.-]*example\.(?:com|org|net))$/i;
const NON_PRODUCTION_HOST = /(?:^|[.-])(?:stg|staging|dev|develop|development|test|testing|qa|uat|sandbox)(?:[.-]|$)/i;
const PRIVATE_ADDRESS = /^(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/;

const SENSITIVE_FILES: readonly { pattern: RegExp; id: string; title: string; severity: string; masvs: MasvsReference; remediation: string }[] = [
  { pattern: /\.(?:p12|pfx|pem|key)$/i, id: 'IPA-FILE-KEY-MATERIAL', title: '鍵・証明書ファイルが同梱されています', severity: 'high', masvs: MASVS.CRYPTO, remediation: 'ファイルを削除してください。秘密鍵を含む場合は失効させ、アプリにはサーバー証明書の公開鍵ハッシュだけを持たせてください。' },
  { pattern: /(?:^|\/)\.env(?:\.[A-Za-z0-9_-]+)?$/, id: 'IPA-FILE-ENV', title: '.env ファイルが同梱されています', severity: 'high', masvs: MASVS.STORAGE, remediation: 'ビルド設定から除外し、含まれていた資格情報を入れ替えてください。' },
  { pattern: /(?:^|\/)\.git\//, id: 'IPA-FILE-GIT', title: 'Git の管理データが同梱されています', severity: 'medium', masvs: MASVS.CODE, remediation: 'Copy Bundle Resources からフォルダ参照を外し、.git を含めないでください。' },
  { pattern: /\.(?:swift|m|mm)$/i, id: 'IPA-FILE-SOURCE', title: 'ソースコードが同梱されています', severity: 'low', masvs: MASVS.CODE, remediation: 'Copy Bundle Resources からソースファイルを外してください。' },
  { pattern: /\.(?:sqlite|sqlite3|db|realm)$/i, id: 'IPA-FILE-DATABASE', title: 'データベースファイルが同梱されています', severity: 'info', masvs: MASVS.STORAGE, remediation: '初期データとして意図したものか確認し、個人情報やテスト用の資格情報が入っていないことを確かめてください。' },
];

/** Bundled file names listed in a sensitive-file finding. */
const FILE_EVIDENCE_SAMPLES = 5;

const INSECURE_TLS_VERSIONS = new Set(['TLSv1.0', 'TLSv1.1']);

/** Values that fill the {placeholders} of a finding's translated title, evidence and remediation in the desktop UI. */
export type TextParams = Readonly<Record<string, string | number>>;

function mobileFinding(input: { id: string; title: string; severity: string; owasp: string; masvs: MasvsReference; location: string; evidence: string; remediation: string; textParams?: TextParams; [extra: string]: unknown }): Finding {
  const { masvs, ...rest } = input;
  return finding({ ...rest, masvs: { id: masvs.id, url: masvs.url } });
}

function bool(value: PlistValue | undefined): boolean {
  return value === true;
}

function dict(value: PlistValue | undefined): PlistDict | undefined {
  return isPlistDict(value) ? value : undefined;
}

function mask(secret: string): string {
  return `${secret.slice(0, 4)}…（${secret.length} 文字）`;
}

/** Language-neutral mask for translated text: the first four characters and the length. */
function maskNeutral(secret: string): string {
  return `${secret.slice(0, 4)}…(${secret.length})`;
}

function shownSamples(values: Iterable<string>, limit: number): string {
  return [...new Set(values)].slice(0, limit).join(', ');
}

function samples(values: Iterable<string>, limit: number): string {
  const unique = [...new Set(values)];
  const shown = shownSamples(unique, limit);
  return unique.length > limit ? `${shown} ほか ${unique.length - limit} 件` : shown;
}

export function transportSecurityFindings(facts: IpaFacts): Finding[] {
  const ats = dict(facts.infoPlist.NSAppTransportSecurity);
  const location = `${facts.infoPlistPath} › NSAppTransportSecurity`;
  const out: Finding[] = [];
  if (!ats) return out;
  if (bool(ats.NSAllowsArbitraryLoads)) {
    out.push(mobileFinding({ id: 'IPA-ATS-ARBITRARY-LOADS', title: 'ATS が全体で無効です（NSAllowsArbitraryLoads）', severity: 'high', owasp: 'A02', masvs: MASVS.NETWORK, location, evidence: 'NSAllowsArbitraryLoads が true です。すべての通信で HTTP と弱い TLS が許可されます。', remediation: 'NSAllowsArbitraryLoads を削除してください。HTTP が必要な接続先だけを NSExceptionDomains に限定し、サーバーは TLS 1.2 以上に対応させてください。' }));
  }
  if (bool(ats.NSAllowsArbitraryLoadsInWebContent)) {
    out.push(mobileFinding({ id: 'IPA-ATS-WEB-CONTENT', title: 'WebView の通信で ATS が無効です', severity: 'medium', owasp: 'A02', masvs: MASVS.NETWORK, location, evidence: 'NSAllowsArbitraryLoadsInWebContent が true です。', remediation: '任意のサイトを表示する必要がなければ削除してください。表示する場合も、認証情報を WebView に渡さないでください。' }));
  }
  const domains = dict(ats.NSExceptionDomains) ?? {};
  for (const [domain, raw] of Object.entries(domains)) {
    const exception = dict(raw);
    if (!exception) continue;
    const where = `${location} › NSExceptionDomains › ${domain}`;
    if (bool(exception.NSExceptionAllowsInsecureHTTPLoads) || bool(exception.NSThirdPartyExceptionAllowsInsecureHTTPLoads)) {
      out.push(mobileFinding({ id: 'IPA-ATS-INSECURE-DOMAIN', title: '特定ドメインへの HTTP 通信を許可しています', severity: 'medium', owasp: 'A02', masvs: MASVS.NETWORK, location: where, evidence: `${domain} に対して平文 HTTP が許可されています${bool(exception.NSIncludesSubdomains) ? '（サブドメインを含む）' : ''}。`, remediation: `${domain} を HTTPS に移行し、例外を削除してください。`, textParams: { domain, target: bool(exception.NSIncludesSubdomains) ? `*.${domain}` : domain } }));
    }
    const minimum = exception.NSExceptionMinimumTLSVersion ?? exception.NSThirdPartyExceptionMinimumTLSVersion;
    if (typeof minimum === 'string' && INSECURE_TLS_VERSIONS.has(minimum)) {
      out.push(mobileFinding({ id: 'IPA-ATS-WEAK-TLS', title: '古い TLS を許可しています', severity: 'medium', owasp: 'A02', masvs: MASVS.NETWORK, location: where, evidence: `${domain} の最低 TLS が ${minimum} です。`, remediation: 'サーバーを TLS 1.2 以上に対応させ、NSExceptionMinimumTLSVersion を削除してください。', textParams: { domain, minimum } }));
    }
  }
  return out;
}

export function platformFindings(facts: IpaFacts): Finding[] {
  const out: Finding[] = [];
  const schemes: string[] = [];
  const urlTypes = facts.infoPlist.CFBundleURLTypes;
  if (Array.isArray(urlTypes)) {
    for (const type of urlTypes) {
      const list = dict(type)?.CFBundleURLSchemes;
      if (Array.isArray(list)) for (const scheme of list) if (typeof scheme === 'string') schemes.push(scheme);
    }
  }
  if (schemes.length) {
    out.push(mobileFinding({ id: 'IPA-URL-SCHEME', title: 'カスタム URL スキームを登録しています', severity: 'info', owasp: 'A01', masvs: MASVS.PLATFORM, location: `${facts.infoPlistPath} › CFBundleURLTypes`, evidence: `スキーム: ${schemes.join(', ')}。他のアプリも同じスキームを登録できます。`, remediation: 'ログインのコールバックや決済結果の受け取りには Universal Links を使ってください。URL から受け取る値は必ず検証し、画面遷移や処理の実行前に認証状態を確認してください。', schemes, textParams: { schemes: schemes.join(', ') } }));
  }
  if (bool(facts.infoPlist.UIFileSharingEnabled)) {
    out.push(mobileFinding({ id: 'IPA-FILE-SHARING', title: 'Documents フォルダを共有しています', severity: 'low', owasp: 'A01', masvs: MASVS.STORAGE, location: `${facts.infoPlistPath} › UIFileSharingEnabled`, evidence: 'UIFileSharingEnabled が true です。PC の Finder やファイルアプリから Documents の中身を読み書きできます。', remediation: '利用者に見せる必要のないファイル（トークン、キャッシュ、データベース）は Library/Application Support に置くか、共有を無効にしてください。' }));
  }
  return out;
}

export function entitlementFindings(facts: IpaFacts): Finding[] {
  const out: Finding[] = [];
  const entitlements = facts.entitlements;
  if (!entitlements) return out;
  if (bool(entitlements['get-task-allow'])) {
    out.push(mobileFinding({ id: 'IPA-DEBUGGABLE', title: 'デバッガの接続を許可するビルドです（get-task-allow）', severity: 'high', owasp: 'A05', masvs: MASVS.RESILIENCE, location: facts.entitlementsPath, evidence: 'get-task-allow が true です。開発用署名のビルドで、プロセスへのデバッガ接続やメモリの読み取りが可能です。', remediation: '配布するビルドは Ad Hoc または App Store の配布用署名で書き出してください（Xcode の Archive → Distribute）。開発用ビルドを利用者に渡さないでください。' }));
  }
  if (entitlements['aps-environment'] === 'development') {
    out.push(mobileFinding({ id: 'IPA-PUSH-DEVELOPMENT', title: '開発用のプッシュ通知環境を使っています', severity: 'low', owasp: 'A05', masvs: MASVS.CODE, location: facts.entitlementsPath, evidence: 'aps-environment が development です。', remediation: '配布用のプロビジョニングプロファイルで署名し、production を使ってください。' }));
  }
  return out;
}

export function binaryFindings(facts: IpaFacts): Finding[] {
  const binary = facts.binary;
  const location = facts.binaryPath;
  if (!binary) {
    return [mobileFinding({ id: 'IPA-BINARY-UNREAD', title: '実行ファイルを検査できませんでした', severity: 'info', owasp: 'UNMAPPED', masvs: MASVS.CODE, location, evidence: '実行ファイルが見つからないか、Mach-O として読めませんでした。', remediation: 'IPA が壊れていないか、CFBundleExecutable が正しいか確認してください。' })];
  }
  const out: Finding[] = [];
  if (binary.encrypted) {
    out.push(mobileFinding({ id: 'IPA-BINARY-ENCRYPTED', title: '実行ファイルが暗号化されています（App Store 版）', severity: 'info', owasp: 'UNMAPPED', masvs: MASVS.CODE, location, evidence: 'FairPlay 暗号化の印が付いています。実行ファイル内の文字列検査は不完全です。', remediation: '完全に検査するには、配布前の Ad Hoc または Development 署名の IPA を検査してください。' }));
  }
  if (binary.isExecutable && !binary.pie) {
    out.push(mobileFinding({ id: 'IPA-BINARY-NO-PIE', title: 'PIE（アドレス配置のランダム化）が無効です', severity: 'medium', owasp: 'A05', masvs: MASVS.CODE, location, evidence: 'Mach-O ヘッダに MH_PIE がありません。', remediation: 'Build Settings の Generate Position-Dependent Code を No にし、既定のリンク設定でビルドし直してください。' }));
  }
  if (binary.allowStackExecution) {
    out.push(mobileFinding({ id: 'IPA-BINARY-EXEC-STACK', title: 'スタック上のコード実行を許可しています', severity: 'high', owasp: 'A05', masvs: MASVS.CODE, location, evidence: 'Mach-O ヘッダに MH_ALLOW_STACK_EXECUTION があります。', remediation: 'リンカ引数から -allow_stack_execute を削除してください。' }));
  }
  if (!binary.encrypted && !binary.stackGuardSymbol) {
    out.push(mobileFinding({ id: 'IPA-BINARY-NO-STACK-GUARD', title: 'スタック保護の痕跡が見つかりません', severity: 'info', owasp: 'A05', masvs: MASVS.CODE, location, evidence: '___stack_chk_guard を参照していません。Swift だけのアプリでは出ないことがあります。', remediation: 'C / Objective-C のコードがある場合は -fstack-protector-strong（Xcode の既定）を外していないか確認してください。' }));
  }
  return out;
}

export function secretFindings(facts: IpaFacts, options: IpaRuleOptions): Finding[] {
  const out: Finding[] = [];
  for (const text of facts.texts) {
    for (const rule of SECRET_PATTERNS) {
      const matches = [...text.content.matchAll(rule.pattern)].map((match) => match[0]);
      if (!matches.length) continue;
      out.push(mobileFinding({ id: rule.id, title: rule.title, severity: rule.severity, owasp: 'A02', masvs: MASVS.CRYPTO, location: text.path, evidence: `${matches.length} 件: ${samples(matches.map(mask), options.maxEvidenceSamples)}${text.scope === 'framework' ? '（同梱フレームワーク内）' : ''}`, remediation: rule.remediation, count: matches.length, textParams: { count: matches.length, samples: shownSamples(matches.map(maskNeutral), options.maxEvidenceSamples) } }));
    }
  }
  return out;
}

export function endpointFindings(facts: IpaFacts, options: IpaRuleOptions): Finding[] {
  const out: Finding[] = [];
  for (const text of facts.texts) {
    if (text.scope !== 'app') continue;
    const insecure = [...text.content.matchAll(HTTP_URL)].map((match) => match[0]).filter((url) => {
      const host = /^http:\/\/([^/:?#]+)/.exec(url)?.[1] ?? '';
      // Single-label names ("http://go/…") are intranet shortcuts or placeholders, not reachable endpoints.
      return host.includes('.') && !HTTP_IDENTIFIER_HOSTS.test(host);
    });
    if (insecure.length) {
      out.push(mobileFinding({ id: 'IPA-HTTP-URL', title: '平文 HTTP の URL が含まれています', severity: 'low', owasp: 'A02', masvs: MASVS.NETWORK, location: text.path, evidence: `${insecure.length} 件: ${samples(insecure, options.maxEvidenceSamples)}`, remediation: '接続先を HTTPS に変更してください。ATS の例外で HTTP を許可している場合は、あわせて例外を削除してください。', count: insecure.length, textParams: { count: insecure.length, samples: shownSamples(insecure, options.maxEvidenceSamples) } }));
    }
    const hosts = [...text.content.matchAll(ANY_URL)].map((match) => match[1] ?? '');
    const nonProduction = hosts.filter((host) => NON_PRODUCTION_HOST.test(host) || PRIVATE_ADDRESS.test(host));
    if (nonProduction.length) {
      out.push(mobileFinding({ id: 'IPA-NON-PRODUCTION-HOST', title: '検証環境・社内向けの接続先が含まれています', severity: 'low', owasp: 'A05', masvs: MASVS.CODE, location: text.path, evidence: `${samples(nonProduction, options.maxEvidenceSamples)}`, remediation: '接続先はビルド構成（Debug / Release）ごとに切り替え、配布ビルドに検証環境の URL を含めないでください。検証環境が外部から到達できる場合は、アクセス制限も確認してください。', hosts: [...new Set(nonProduction)], textParams: { samples: shownSamples(nonProduction, options.maxEvidenceSamples) } }));
    }
  }
  return out;
}

export function fileFindings(facts: IpaFacts): Finding[] {
  const out: Finding[] = [];
  for (const rule of SENSITIVE_FILES) {
    const matched = facts.files.filter((file) => file.path.startsWith(`${facts.appPath}/`) && rule.pattern.test(file.path));
    if (!matched.length) continue;
    const first = matched[0]?.path ?? facts.appPath;
    out.push(mobileFinding({ id: rule.id, title: rule.title, severity: rule.severity, owasp: rule.id === 'IPA-FILE-DATABASE' || rule.id === 'IPA-FILE-SOURCE' ? 'A05' : 'A02', masvs: rule.masvs, location: first, evidence: `${matched.length} 件: ${samples(matched.map((file) => file.path.slice(facts.appPath.length + 1)), FILE_EVIDENCE_SAMPLES)}`, remediation: rule.remediation, count: matched.length, textParams: { count: matched.length, samples: shownSamples(matched.map((file) => file.path.slice(facts.appPath.length + 1)), FILE_EVIDENCE_SAMPLES) } }));
  }
  return out;
}

const SEVERITY_RANK: Readonly<Record<string, number>> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

/** All IPA findings, most severe first. */
export function evaluateIpa(facts: IpaFacts, options: IpaRuleOptions): Finding[] {
  const all = [
    ...transportSecurityFindings(facts),
    ...entitlementFindings(facts),
    ...binaryFindings(facts),
    ...secretFindings(facts, options),
    ...fileFindings(facts),
    ...endpointFindings(facts, options),
    ...platformFindings(facts),
  ];
  return all.sort((a, b) => (SEVERITY_RANK[a.severity ?? 'info'] ?? 5) - (SEVERITY_RANK[b.severity ?? 'info'] ?? 5));
}
