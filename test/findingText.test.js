'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.join(__dirname, '..');
const messagesFor = (locale) => JSON.parse(fs.readFileSync(path.join(root, 'public/i18n', `${locale}.json`), 'utf8'));
const translatorFor = (messages) => (key, values = {}) => (messages[key] || key).replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? `{${name}}`));
const loadFindingText = async () => (await import(pathToFileURL(path.join(root, 'public/generated/security/sastMetadata.js')).href)).findingText;

const PASSIVE_IDS = [
  'DAST-HEADER-CONTENT-SECURITY-POLICY', 'DAST-HEADER-STRICT-TRANSPORT-SECURITY', 'DAST-HEADER-X-CONTENT-TYPE-OPTIONS',
  'DAST-HEADER-X-FRAME-OPTIONS', 'DAST-HEADER-REFERRER-POLICY', 'DAST-HEADER-PERMISSIONS-POLICY',
  'DAST-HTTP', 'DAST-COOKIE-SECURE', 'DAST-MIXED-CONTENT', 'DAST-PASSWORD-GET', 'DAST-CSRF-INDICATOR', 'DAST-INLINE-SCRIPT', 'DAST-ACTIVE-NOTICE',
];

test('passive DAST findings are shown in the interface language with their counts', async () => {
  const findingText = await loadFindingText();
  const en = translatorFor(messagesFor('en'));
  const header = { id: 'DAST-HEADER-CONTENT-SECURITY-POLICY', title: 'CSP 未設定', evidence: 'Content-Security-Policy ヘッダーがありません。', remediation: '…' };
  assert.equal(findingText(header, 'title', en), 'Missing Content-Security-Policy');
  assert.equal(findingText(header, 'evidence', en), 'The Content-Security-Policy header is missing.');
  const mixed = { id: 'DAST-MIXED-CONTENT', title: 'Mixed Content', evidence: '3 件の HTTP リソースを検出しました。', count: 3 };
  assert.equal(findingText(mixed, 'evidence', en), 'Found 3 resources loaded over HTTP.');
  assert.equal(findingText(mixed, 'evidence', translatorFor(messagesFor('fr'))), '3 ressources chargées en HTTP détectées.');
});

test('finding text falls back to the scanner text when no translation or count applies', async () => {
  const findingText = await loadFindingText();
  const en = translatorFor(messagesFor('en'));
  const withoutCount = { id: 'DAST-MIXED-CONTENT', evidence: '3 件の HTTP リソースを検出しました。' };
  assert.equal(findingText(withoutCount, 'evidence', en), withoutCount.evidence);
  const navigation = { id: 'DAST-NAVIGATION', title: 'ページへ到達できません', evidence: 'net::ERR_CONNECTION_REFUSED' };
  assert.equal(findingText(navigation, 'title', en), 'Page could not be reached');
  assert.equal(findingText(navigation, 'evidence', en), 'net::ERR_CONNECTION_REFUSED');
  const zap = { id: 'ZAP-10038', title: 'Content Security Policy (CSP) Header Not Set' };
  assert.equal(findingText(zap, 'title', en), zap.title);
  assert.equal(findingText(null, 'title', en), '');
});

test('every passive DAST check has English and French text', () => {
  for (const locale of ['en', 'fr']) {
    const messages = messagesFor(locale);
    for (const id of PASSIVE_IDS) for (const field of ['title', 'evidence', 'remediation']) {
      assert.ok(messages[`dast.${id}.${field}`], `${locale}: dast.${id}.${field}`);
    }
  }
});
