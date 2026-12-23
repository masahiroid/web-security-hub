import fs from 'node:fs';
import path from 'node:path';
import { scanIpaArchive, IpaFormatError } from './ipaInspector';
import { DEFAULT_IPA_SCAN_LIMITS, type IpaScanLimits } from './ipaPolicy';
import { createIpaRunId, renderIpaHtml, renderIpaMarkdown, renderIpaSarif, type IpaReport } from './ipaReport';
import { openZip } from './zipArchive';

/** Adapter: scan an IPA file on disk and keep its reports under a results directory, for the desktop UI. */

/** URL prefix under which the server serves saved IPA reports. */
export const IPA_REPORT_URL_PREFIX = '/api/security/ipa-scans';
/** Files written for each run; the serving route accepts only these names. */
export const IPA_REPORT_FILES = Object.freeze({ json: 'ipa-result.json', markdown: 'report.md', html: 'report.html', sarif: 'report.sarif' });

export interface IpaStoredReport extends IpaReport {
  readonly report: { readonly runId: string; readonly urls: Readonly<Record<keyof typeof IPA_REPORT_FILES, string>> };
}

export interface IpaReportStoreOptions {
  readonly reportRoot: string;
  readonly limits?: IpaScanLimits;
}

export function createIpaReportStore(options: IpaReportStoreOptions) {
  const limits = options.limits ?? DEFAULT_IPA_SCAN_LIMITS;
  const reportRoot = options.reportRoot;

  function uniqueRunId(now: Date): string {
    const base = createIpaRunId(now);
    let candidate = base;
    for (let index = 2; fs.existsSync(path.join(reportRoot, candidate)); index += 1) candidate = `${base}-${index}`;
    return candidate;
  }

  /** Checks and reads the file through one descriptor, so the file that was checked is the file that is read. */
  function readIpa(ipaPath: string): Buffer {
    let descriptor: number;
    try { descriptor = fs.openSync(ipaPath, 'r'); } catch { throw new IpaFormatError('IPA ファイルが見つかりません'); }
    try {
      const stat = fs.fstatSync(descriptor);
      if (!stat.isFile()) throw new IpaFormatError('IPA ファイルが見つかりません');
      if (stat.size > limits.maxArchiveBytes) throw new IpaFormatError(`IPA が上限 ${limits.maxArchiveBytes} バイトを超えています`);
      return fs.readFileSync(descriptor);
    } finally { fs.closeSync(descriptor); }
  }

  /** Reads and scans the IPA at an absolute path, then writes JSON, Markdown, HTML and SARIF reports. */
  function scanAndPersist(ipaPath: string, now: Date = new Date()): IpaStoredReport {
    if (!path.isAbsolute(ipaPath)) throw new IpaFormatError('IPA ファイルの絶対パスを指定してください');
    if (!/\.ipa$/i.test(ipaPath)) throw new IpaFormatError('拡張子が .ipa のファイルを指定してください');
    const scan = scanIpaArchive(openZip(readIpa(ipaPath), limits), limits);
    const runId = uniqueRunId(now);
    const report: IpaReport = { runId, generatedAt: now.toISOString(), ipa: path.basename(ipaPath), ...scan };
    const runDir = path.join(reportRoot, runId);
    fs.mkdirSync(runDir, { recursive: true });
    fs.writeFileSync(path.join(runDir, IPA_REPORT_FILES.json), JSON.stringify(report, null, 2) + '\n', 'utf8');
    fs.writeFileSync(path.join(runDir, IPA_REPORT_FILES.markdown), renderIpaMarkdown(report), 'utf8');
    fs.writeFileSync(path.join(runDir, IPA_REPORT_FILES.html), renderIpaHtml(report), 'utf8');
    fs.writeFileSync(path.join(runDir, IPA_REPORT_FILES.sarif), JSON.stringify(renderIpaSarif(report), null, 2) + '\n', 'utf8');
    const base = `${IPA_REPORT_URL_PREFIX}/${runId}`;
    const urls = { json: `${base}/${IPA_REPORT_FILES.json}`, markdown: `${base}/${IPA_REPORT_FILES.markdown}`, html: `${base}/${IPA_REPORT_FILES.html}`, sarif: `${base}/${IPA_REPORT_FILES.sarif}` };
    return { ...report, report: { runId, urls } };
  }

  return { REPORT_ROOT: reportRoot, scanAndPersist };
}
