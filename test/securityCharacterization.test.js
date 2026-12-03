'use strict';
// Characterization of core/security: outputs must stay identical across the TypeScript migration.
// Regenerate deliberately with UPDATE_GOLDEN=1 only when a behavior change is intended.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'wsh-security-'));
process.env.WEB_SECURITY_HUB_DATA_DIR = temporary;
const { OWASP, finding } = require('../core/security/owasp');
const { ZapClient, zapAlertsToFindings, mapCasesToAlerts } = require('../core/security/zapClient');
const { analyzeResponse } = require('../core/security/dynamic/passiveAnalyzer');
const { createRequestCollector } = require('../core/security/dynamic/requestCollector');
const { scanStatic } = require('../core/security/staticScanner');
const { persistStaticReport, renderMarkdown, renderHtml, renderSarif, createRunId, REPORT_ROOT } = require('../core/security/staticReport');
const { scanDynamic } = require('../core/security/dynamicScanner');

const GOLDEN_DIR = path.join(__dirname, 'golden', 'security');
test.after(() => fs.rmSync(temporary, { recursive: true, force: true }));

function checkGolden(name, actual) {
  const file = path.join(GOLDEN_DIR, `${name}.json`);
  let serialized = JSON.stringify(actual, null, 2) + '\n';
  // Reports use the platform separator for source locations; compare them in POSIX form.
  if (process.platform === 'win32') serialized = serialized.replace(/([\w.-])(?:\\\\)+(?=[\w.-]+\.(?:js|yml)\b)/g, '$1/');
  if (process.env.UPDATE_GOLDEN === '1') {
    fs.mkdirSync(GOLDEN_DIR, { recursive: true });
    fs.writeFileSync(file, serialized, 'utf8');
  }
  assert.equal(serialized, fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
}

function listen(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

const ZAP_ALERTS = [
  { pluginId: '10021', alert: 'X-Content-Type-Options Header Missing', riskcode: '1', confidence: 'Medium', url: 'http://t.test/a#frag', description: 'desc', evidence: 'ev', other: 'other', solution: 'fix', cweid: '693', wascid: '15', reference: 'ref' },
  { alert: '', risk: '3', url: 'http://t.test/b', description: 'x'.repeat(2100) },
  { pluginId: '1', riskcode: '2' },
  { pluginId: '2', riskcode: 'abc', url: 'not a url' },
];
const ZAP_MESSAGES = [
  { requestHeader: 'GET http://t.test/a HTTP/1.1\r\nX-Web-Security-Case-Id: case-1\r\n' },
  { requestHeader: 'POST http://t.test/a#x HTTP/1.1\r\nx-web-security-case-id:  case-2 \r\n' },
  { requestHeader: 'GET http://t.test/a HTTP/1.1\r\nX-Web-Security-Case-Id: case-1\r\n' },
  { requestHeader: 'GET not a url HTTP/1.1\r\nX-Web-Security-Case-Id: case-3\r\n' },
  { requestHeader: 'GET http://t.test/b HTTP/1.1\r\n' },
  {},
];

test('OWASP catalog, finding factory and ZAP alert mapping are unchanged', () => {
  checkGolden('zap-mapping', {
    owasp: OWASP,
    finding: finding({ id: 'X', title: 't', severity: 'low', owasp: 'A03', location: 'l', evidence: 'e', remediation: 'r', extra: 1 }),
    unknownOwasp: finding({ id: 'Y', owasp: 'A99' }),
    findings: zapAlertsToFindings(ZAP_ALERTS),
    mapped: mapCasesToAlerts(ZAP_ALERTS, ZAP_MESSAGES),
  });
});

test('passive response analysis and request collection are unchanged', () => {
  const full = { 'content-security-policy': "default-src 'self'", 'strict-transport-security': 'max-age=1', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'permissions-policy': 'camera=()' };
  const listeners = [];
  const page = { on: (event, fn) => listeners.push([event, fn]) };
  const collector = createRequestCollector('http://t.test');
  collector.attach(page);
  const fire = (url, method = 'GET', type = 'document') => listeners.forEach(([, fn]) => fn({ url: () => url, method: () => method, resourceType: () => type }));
  fire('http://t.test/a'); fire('http://t.test/a'); fire('http://t.test/a', 'POST', 'xhr'); fire('http://other.test/'); fire('::bad::');
  checkGolden('passive', {
    none: analyzeResponse({ url: 'http://t.test/', headers: {} }),
    secureHttps: analyzeResponse({ url: 'https://t.test/', headers: full }),
    insecureCookie: analyzeResponse({ url: 'https://t.test/', headers: { ...full, 'set-cookie': 'a=b; HttpOnly' } }),
    secureCookie: analyzeResponse({ url: 'https://t.test/', headers: { ...full, 'set-cookie': 'a=b;  Secure' } }),
    events: listeners.map(([event]) => event),
    requests: collector.requests,
  });
});

test('static scan and report rendering are unchanged', () => {
  const source = path.join(temporary, 'source');
  fs.mkdirSync(path.join(source, 'src'), { recursive: true });
  fs.mkdirSync(path.join(source, 'node_modules'), { recursive: true });
  fs.writeFileSync(path.join(source, 'src', 'app.js'), "const express=require('express'); const app=express();\napp.post('/calc',(req,res)=>{eval(req.body.a);});\nconst password = 'hunter2hunter2';\n");
  fs.writeFileSync(path.join(source, 'node_modules', 'skip.js'), 'eval(x)');
  fs.writeFileSync(path.join(source, 'notes.txt'), 'eval(x)');
  fs.writeFileSync(path.join(source, 'config.yml'), 'secret: abc\n');
  const progress = [];
  const scan = scanStatic({ sourceDir: source, onProgress: (line) => progress.push(line.replace(/\\/g, '/')) });
  assert.equal(scan.sourceDir, path.resolve(source));
  assert.match(scan.scannedAt, /^\d{4}-\d\d-\d\dT/);
  const report = { runId: 'sast-20260101000000', generatedAt: '2026-01-01T00:00:00.000Z', sourceDir: '<src> & "q"', filesScanned: scan.filesScanned, summary: scan.summary, findings: scan.findings };
  const empty = { ...report, findings: [], summary: { critical: 0, high: 0, medium: 0, low: 0, info: 0 } };
  const odd = { ...report, findings: [{ id: 'R<1>', title: 'T', severity: 'medium', location: 'a/b.js', evidence: 'e', remediation: 'r' }, { id: 'R<1>', title: 'T', severity: 'low', location: 'x:12', evidence: 'e', remediation: 'r' }] };
  checkGolden('static', {
    progress, filesScanned: scan.filesScanned, summary: scan.summary, findings: scan.findings,
    markdown: renderMarkdown(report), html: renderHtml(report), sarif: renderSarif(report),
    emptyMarkdown: renderMarkdown(empty), emptyHtml: renderHtml(empty),
    oddMarkdown: renderMarkdown(odd), oddHtml: renderHtml(odd), oddSarif: renderSarif(odd),
    runId: createRunId(new Date('2026-03-04T05:06:07.890Z')),
  });
  assert.throws(() => scanStatic({ sourceDir: path.join(temporary, 'missing') }), /ソースディレクトリ/);
  const now = new Date('2026-03-04T05:06:07.890Z');
  const first = persistStaticReport(scan, now);
  const second = persistStaticReport(scan, now);
  assert.deepEqual([first.runId, second.runId], ['sast-20260304050607', 'sast-20260304050607-2']);
  assert.equal(second.urls.sarif, '/api/security/static-scans/sast-20260304050607-2/report.sarif');
  assert.deepEqual(fs.readdirSync(path.join(REPORT_ROOT, first.runId)).sort(), ['report.html', 'report.md', 'report.sarif', 'sast-result.json']);
  assert.equal(fs.readFileSync(path.join(REPORT_ROOT, first.runId, 'report.md'), 'utf8'), renderMarkdown({ runId: first.runId, generatedAt: now.toISOString(), sourceDir: scan.sourceDir, filesScanned: scan.filesScanned, summary: scan.summary, findings: scan.findings }));
});

test('ZAP client requests, errors and scan polling are unchanged', async (t) => {
  const seen = [];
  let polls = 0;
  const zap = await listen((req, res) => {
    const url = new URL(req.url, 'http://zap');
    seen.push(`${url.pathname}?${[...url.searchParams].map(([k, v]) => `${k}=${v}`).join('&')}`);
    const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
    if (url.pathname === '/JSON/core/view/version/') return send(200, { version: '2.16.0' });
    if (url.pathname === '/JSON/ascan/action/scan/') return send(200, { scan: '7' });
    if (url.pathname === '/JSON/ascan/view/status/') return send(200, { status: String(++polls >= 2 ? 100 : 40) });
    if (url.pathname === '/JSON/core/view/alerts/') return send(200, url.searchParams.get('baseurl') === 'empty' ? {} : { alerts: ZAP_ALERTS.slice(0, 1) });
    if (url.pathname === '/JSON/core/view/messages/') return send(200, { messages: ZAP_MESSAGES.slice(0, 1) });
    if (url.pathname === '/bad-code') return send(200, { code: 'bad', message: 'denied' });
    if (url.pathname === '/bad-detail') return send(500, { detail: 'boom' });
    return send(404, 'not json');
  });
  t.after(() => zap.close());
  const base = `http://127.0.0.1:${zap.address().port}`;
  const client = new ZapClient({ baseUrl: `${base}/`, apiKey: 'k' });
  const plain = new ZapClient({ baseUrl: base });
  const progress = [];
  const errors = [];
  for (const p of ['/bad-code', '/bad-detail', '/missing']) await client.get(p).catch((e) => errors.push(e.message));
  const result = {
    baseUrl: client.baseUrl.replace(base, '<zap>'),
    defaultBase: new ZapClient().baseUrl,
    version: await client.version(),
    scanId: await client.startActiveScan('http://t.test/'),
    wait: await client.waitForScan('7', { onProgress: (line) => progress.push(line) }),
    timedOut: await plain.waitForScan('7', { timeoutMs: 0 }),
    alerts: await client.alerts('http://t.test/'),
    noAlerts: await plain.alerts('empty'),
    messages: await client.messages('http://t.test/'),
    progress,
    errors,
    requests: seen,
  };
  checkGolden('zap-client', result);
});

test('dynamic passive scan of a local site is unchanged', { timeout: 120_000 }, async (t) => {
  const pages = {
    '/': '<html><head><title>Home</title><script src="http://insecure.test/x.js"></script></head><body><a href="/login">login</a> <a href="/about#x">about</a> <a href="https://elsewhere.test/">ext</a><button onclick="1">b</button></body></html>',
    '/login': '<html><head><title>Login</title></head><body><form method="get" action="/session"><input type="password" name="p"></form><form method="post"><input type="hidden" name="csrf_token" value="1"><input type="password" name="q"></form><a href="/missing">missing</a></body></html>',
    '/about': '<html><head><title>About</title></head><body><a href="/">home</a></body></html>',
  };
  const site = await listen((req, res) => {
    const url = new URL(req.url, 'http://site');
    const body = pages[url.pathname];
    if (!body) { res.writeHead(404, { 'content-type': 'text/html' }); return res.end('<title>Missing</title>'); }
    res.writeHead(200, { 'content-type': 'text/html', 'x-frame-options': 'DENY', ...(url.pathname === '/login' ? { 'set-cookie': 'sid=1; HttpOnly' } : {}) });
    res.end(body);
  });
  t.after(() => site.close());
  const origin = `http://127.0.0.1:${site.address().port}`;
  await assert.rejects(scanDynamic({ targetUrl: 'ftp://x.test/' }), /http\(s\) URL/);
  const progress = [];
  const passive = await scanDynamic({ targetUrl: `${origin}/`, maxPages: 10, maxDepth: 2, onProgress: (line) => progress.push(line) });
  const active = await scanDynamic({ targetUrl: `${origin}/login`, maxPages: 1, maxDepth: 0, allowActiveScan: true, scenario: { login: { url: `${origin}/login` }, steps: [] } });
  const scrub = (value) => JSON.parse(JSON.stringify(value).split(origin).join('<origin>'));
  assert.match(passive.scannedAt, /^\d{4}-\d\d-\d\dT/);
  const shape = ({ scannedAt, ...rest }) => (assert.equal(typeof scannedAt, 'string'), rest);
  checkGolden('dynamic', scrub({ passive: shape(passive), active: shape(active), progress }));
});
