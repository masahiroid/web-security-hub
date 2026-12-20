'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseDynamicScanArguments, compareWithBaseline, parseBaselineReport, renderDynamicMarkdown, createDynamicScanCli,
} = require('../core/generated/security/typed/dynamicScanCli');
const { UsageError, EXIT_OK, EXIT_FINDINGS, EXIT_ERROR } = require('../core/generated/security/typed/staticScanCli');

const finding = (id, severity, location) => ({ id, title: `${id} title`, severity, owasp: { id: 'A05' }, location, evidence: 'e', remediation: 'r' });

function harness({ findings = [], files = {}, apiKey } = {}) {
  const calls = { requests: [], written: {}, out: [], err: [] };
  const cli = createDynamicScanCli({
    scanDynamic: async (request) => { calls.requests.push(request); return { mode: request.allowActiveScan ? 'safe-active' : 'passive', pages: [{}, {}], findings }; },
    readFile: (file) => { if (!(file in files)) throw new Error(`missing ${file}`); return files[file]; },
    writeFile: (file, content) => { calls.written[file] = content; },
    zapApiKey: () => apiKey,
    stdout: (line) => calls.out.push(line),
    stderr: (line) => calls.err.push(line),
    now: () => new Date('2026-12-20T00:00:00Z'),
  });
  return { cli, calls };
}

test('arguments: defaults, limits and safety rules', () => {
  const parsed = parseDynamicScanArguments(['https://staging.example/', '--json', 'r.json', '--max-pages', '5', '--zap-url', 'http://127.0.0.1:8090', '--zap-wait-minutes', '3']);
  assert.equal(parsed.targetUrl, 'https://staging.example/');
  assert.equal(parsed.maxPages, 5);
  assert.equal(parsed.zapWaitMinutes, 3);
  assert.equal(parsed.active, false);
  assert.equal(parseDynamicScanArguments(['https://x.example', '--active', '--confirm-authorized']).active, true);
  for (const argv of [[], ['ftp://x.example'], ['notaurl'], ['https://x.example', '--active'], ['https://x.example', '--max-pages', '0'], ['https://x.example', '--max-pages', '9999'], ['https://x.example', '--zap-proxy', 'http://127.0.0.1:8090'], ['https://x.example', '--fail-on-new-only'], ['https://x.example', '--zap-url', 'file:///etc'], ['https://x.example', '--unknown', 'v']]) {
    assert.throws(() => parseDynamicScanArguments(argv), UsageError, argv.join(' '));
  }
});

test('baseline comparison keys findings by rule and location', () => {
  const comparison = compareWithBaseline([finding('A', 'high', '/a'), finding('B', 'low', '/b')], [finding('A', 'high', '/a'), finding('C', 'medium', '/c')]);
  assert.deepEqual(comparison.added.map((item) => item.id), ['B']);
  assert.deepEqual(comparison.resolved.map((item) => item.id), ['C']);
  assert.equal(comparison.unchanged, 1);
  assert.throws(() => parseBaselineReport('{'), /not valid JSON/);
  assert.throws(() => parseBaselineReport('{"x":1}'), /no findings list/);
  assert.equal(parseBaselineReport('{"findings":[{"id":"A"},{"nope":1}]}').length, 1);
});

test('markdown escapes table cells and states the limitation', () => {
  const markdown = renderDynamicMarkdown({ tool: 'web-security-hub dynamic-scan', generatedAt: 'now', targetUrl: 'https://x.example', mode: 'passive', pagesScanned: 1, zap: undefined, summary: { critical: 0, high: 0, medium: 0, low: 1, info: 0 }, findings: [{ ...finding('A', 'low', '/a'), evidence: 'a|b\nc' }] });
  assert.match(markdown, /a\\\|b c/);
  assert.match(renderDynamicMarkdown({ tool: 't', generatedAt: 'n', targetUrl: 'u', mode: 'passive', pagesScanned: 0, zap: undefined, summary: {}, findings: [{ ...finding('A', 'low', '/a'), evidence: 'x\\|y' }] }), /x\\\\\\|y/);
  assert.match(markdown, /does not prove the target is safe/);
});

test('run: passive scan writes reports and fails on high findings', async () => {
  const { cli, calls } = harness({ findings: [finding('DAST-X', 'high', 'https://x.example/')] });
  assert.equal(await cli.run(['https://x.example', '--json', 'r.json', '--markdown', 'r.md']), EXIT_FINDINGS);
  assert.equal(calls.requests[0].allowActiveScan, false);
  assert.equal(calls.requests[0].zap, undefined);
  assert.equal(JSON.parse(calls.written['r.json']).summary.high, 1);
  assert.match(calls.written['r.md'], /Dynamic Assessment/);
  assert.equal(await harness().cli.run(['https://x.example']), EXIT_OK);
});

test('run: ZAP settings, key from the environment and scenario file', async () => {
  const { cli, calls } = harness({ apiKey: 'k', files: { 's.json': '{"steps":[]}' } });
  assert.equal(await cli.run(['https://x.example', '--zap-url', 'http://127.0.0.1:8090', '--zap-proxy', 'http://127.0.0.1:8090', '--zap-wait-minutes', '2', '--scenario', 's.json', '--active', '--confirm-authorized']), EXIT_OK);
  const request = calls.requests[0];
  assert.deepEqual(request.zap, { enabled: true, baseUrl: 'http://127.0.0.1:8090/', proxyUrl: 'http://127.0.0.1:8090/', apiKey: 'k', maxWaitMs: 120000 });
  assert.deepEqual(request.scenario, { steps: [] });
  assert.equal(request.allowActiveScan, true);
});

test('run: --fail-on-new-only ignores findings already in the baseline', async () => {
  const known = finding('DAST-X', 'high', '/a');
  const files = { 'old.json': JSON.stringify({ findings: [known] }) };
  assert.equal(await harness({ findings: [known], files }).cli.run(['https://x.example', '--baseline', 'old.json', '--fail-on-new-only']), EXIT_OK);
  assert.equal(await harness({ findings: [known, finding('DAST-Y', 'high', '/b')], files }).cli.run(['https://x.example', '--baseline', 'old.json', '--fail-on-new-only']), EXIT_FINDINGS);
  assert.equal(await harness({ findings: [known], files }).cli.run(['https://x.example', '--baseline', 'old.json']), EXIT_FINDINGS);
});

test('run: usage and read errors exit with the error code', async () => {
  const { cli, calls } = harness();
  assert.equal(await cli.run(['https://x.example', '--active']), EXIT_ERROR);
  assert.match(calls.err.join('\n'), /confirm-authorized/);
  assert.equal(await cli.run(['https://x.example', '--baseline', 'missing.json']), EXIT_ERROR);
  assert.equal(await cli.run(['--help']), EXIT_OK);
});
