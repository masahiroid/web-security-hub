'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { ZapClient } = require('../core/generated/security/typed/zapClient');

test('active scan covers the target subtree without a ZAP context, and reports how many requests it sent', async (t) => {
  const seen = [];
  const zap = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://zap');
    seen.push(url);
    res.writeHead(200, { 'content-type': 'application/json' });
    if (url.pathname === '/JSON/ascan/action/scan/') return res.end(JSON.stringify({ scan: '3' }));
    if (url.pathname === '/JSON/ascan/view/messagesIds/') return res.end(JSON.stringify({ messagesIds: ['1', '2', '3'] }));
    return res.end('{}');
  });
  await new Promise((resolve) => zap.listen(0, '127.0.0.1', resolve));
  t.after(() => zap.close());
  const client = new ZapClient({ baseUrl: `http://127.0.0.1:${zap.address().port}` });
  assert.equal(await client.startActiveScan('https://staging.example.jp/'), '3');
  const scan = seen[0].searchParams;
  assert.equal(scan.get('url'), 'https://staging.example.jp/');
  assert.equal(scan.get('recurse'), 'true');
  // With no context defined, inScopeOnly=true makes ZAP send nothing at all.
  assert.equal(scan.get('inScopeOnly'), 'false');
  assert.equal(await client.activeScanRequestCount('3'), 3);
  assert.equal(seen[1].searchParams.get('scanId'), '3');
});
