import * as fs from 'node:fs';
import * as path from 'node:path';
import { finding, summarizeFindings, type Finding, type SeveritySummary } from './owasp';

/** Bounds of one static scan: files beyond these limits are skipped, not truncated. */
export const MAX_FILES = 3000;
export const MAX_FILE_SIZE_BYTES = 1024 * 1024;
const TEXT_EXTENSIONS: ReadonlySet<string> = new Set(['.js', '.cjs', '.mjs', '.ts', '.tsx', '.jsx', '.json', '.yaml', '.yml', '.env', '.properties', '.java', '.py', '.rb', '.php', '.go', '.cs', '.html', '.htm']);
const SKIPPED_DIRECTORIES: ReadonlySet<string> = new Set(['node_modules', '.git', 'dist', 'build', 'coverage']);

export interface StaticRuleMatch {
  id: string;
  title: string;
  severity: string;
  owasp: string;
  evidence: string;
  remediation: string;
  startOffset: number;
  endOffset: number;
}

export interface StaticScannerDeps {
  /** SAST instance metadata (identity, digest, span, route mapping) for one match. */
  createStaticFileAnalysis(bytes: Uint8Array, relativePath: string): { at(ruleId: string, startOffset: number, endOffset: number): object };
  staticMatches(source: string): Iterable<StaticRuleMatch>;
}

export interface StaticScanResult {
  sourceDir: string;
  scannedAt: string;
  filesScanned: number;
  findings: Finding[];
  summary: SeveritySummary;
}

function collect(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIPPED_DIRECTORIES.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (out.length < MAX_FILES && TEXT_EXTENSIONS.has(path.extname(entry.name).toLowerCase()) && fs.statSync(full).size <= MAX_FILE_SIZE_BYTES) out.push(full);
    }
  };
  walk(root);
  return out;
}

export function createStaticScanner(deps: StaticScannerDeps) {
  function scanStatic({ sourceDir, onProgress = () => {} }: { sourceDir: string; onProgress?: ((line: string) => void) | undefined }): StaticScanResult {
    const root = path.resolve(sourceDir);
    if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error('読み取り可能なソースディレクトリを指定してください');
    const files = collect(root);
    const findings: Finding[] = [];
    for (const file of files) {
      onProgress(`解析中: ${path.relative(root, file)}`);
      const bytes = fs.readFileSync(file);
      const content = bytes.toString('utf8');
      const rel = path.relative(root, file);
      const lineOf = (index: number): number => content.slice(0, index).split('\n').length;
      const analysis = deps.createStaticFileAnalysis(bytes, rel);
      for (const match of deps.staticMatches(content)) {
        const { startOffset, endOffset, ...details } = match;
        findings.push(finding({ ...details, location: `${rel}:${lineOf(startOffset)}`, ...analysis.at(details.id, startOffset, endOffset) }));
      }
    }
    return { sourceDir: root, scannedAt: new Date().toISOString(), filesScanned: files.length, findings, summary: summarizeFindings(findings) };
  }
  return { scanStatic };
}
