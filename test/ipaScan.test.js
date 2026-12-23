'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { spawnSync } = require('node:child_process');
const { parsePlist, extractEmbeddedXmlPlist, PlistError } = require('../core/generated/mobile/typed/ipa/plist');
const { inspectMachO } = require('../core/generated/mobile/typed/ipa/machO');
const { openZip, ZipError } = require('../core/generated/mobile/typed/ipa/zipArchive');
const { scanIpaArchive } = require('../core/generated/mobile/typed/ipa/ipaInspector');
const { DEFAULT_IPA_SCAN_LIMITS } = require('../core/generated/mobile/typed/ipa/ipaPolicy');
const { parseIpaScanArguments } = require('../core/generated/mobile/typed/ipaScanCli');
const { UsageError } = require('../core/generated/security/typed/staticScanCli');

const cli = path.join(__dirname, '..', 'core', 'cli', 'ipaScan.js');
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });

// Binary plist made with "plutil -convert binary1" from an Info.plist that enables
// NSAllowsArbitraryLoads, an insecure TLS 1.0 exception domain, file sharing and a URL scheme.
const DIRTY_INFO_BPLIST = Buffer.from('YnBsaXN0MDDZAQIDBAUGBwgJCgsMDRAZGh8gXxAaQ0ZCdW5kbGVTaG9ydFZlcnNpb25TdHJpbmdfEBJDRkJ1bmRsZUlkZW50aWZpZXJVUmF0aW9fEBZOU0FwcFRyYW5zcG9ydFNlY3VyaXR5XxAUVUlGaWxlU2hhcmluZ0VuYWJsZWRfEBNDRkJ1bmRsZURpc3BsYXlOYW1lXxAQQ0ZCdW5kbGVVUkxUeXBlc18QEkNGQnVuZGxlRXhlY3V0YWJsZV8QD0NGQnVuZGxlVmVyc2lvblMxLjJfEBJqcC5leGFtcGxlLmZpeHR1cmUjP/gAAAAAAADSDg8QEV8QFk5TQWxsb3dzQXJiaXRyYXJ5TG9hZHNfEBJOU0V4Y2VwdGlvbkRvbWFpbnMJ0RITXxARbGVnYWN5LmV4YW1wbGUuanDSFBUWEF8QHE5TRXhjZXB0aW9uTWluaW11bVRMU1ZlcnNpb25fECJOU0V4Y2VwdGlvbkFsbG93c0luc2VjdXJlSFRUUExvYWRzV1RMU3YxLjAJCWYw1TCjMK8wuTDBMOOhG9EcHV8QEkNGQnVuZGxlVVJMU2NoZW1lc6EeWmZpeHR1cmVhcHBXRml4dHVyZRAiAAgAGwA4AE0AUwBsAIMAmQCsAMEA0wDXAOwA9QD6ARMBKAEpASwBQAFFAWQBiQGRAZIBkwGgAaIBpQG6AbwBxwHPAAAAAAAAAgEAAAAAAAAAIQAAAAAAAAAAAAAAAAAAAdE=', 'base64');

const MH_PIE = 0x200000;
const MH_ALLOW_STACK_EXECUTION = 0x20000;

function xmlPlist(body) {
  return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>${body}</dict></plist>`);
}

/** A thin arm64 Mach-O executable with the given header flags, optional entitlements signature and body text. */
function machO({ flags, entitlements, body = '' }) {
  const bodyBytes = Buffer.from(body, 'latin1');
  const commands = [];
  const encryption = Buffer.alloc(24);
  encryption.writeUInt32LE(0x2c, 0); encryption.writeUInt32LE(24, 4);
  commands.push(encryption);
  let signature = Buffer.alloc(0);
  if (entitlements) {
    const xml = xmlPlist(entitlements);
    const blob = Buffer.alloc(8 + xml.length);
    blob.writeUInt32BE(0xfade7171, 0); blob.writeUInt32BE(blob.length, 4); xml.copy(blob, 8);
    const superBlob = Buffer.alloc(20);
    superBlob.writeUInt32BE(0xfade0cc0, 0); superBlob.writeUInt32BE(20 + blob.length, 4); superBlob.writeUInt32BE(1, 8);
    superBlob.writeUInt32BE(5, 12); superBlob.writeUInt32BE(20, 16);
    signature = Buffer.concat([superBlob, blob]);
    commands.push(Buffer.alloc(16));
  }
  const header = Buffer.alloc(32);
  const sizeOfCommands = commands.reduce((total, command) => total + command.length, 0);
  header.writeUInt32LE(0xfeedfacf, 0); header.writeUInt32LE(0x0100000c, 4); header.writeUInt32LE(2, 12);
  header.writeUInt32LE(commands.length, 16); header.writeUInt32LE(sizeOfCommands, 20); header.writeUInt32LE(flags, 24);
  const signatureOffset = 32 + sizeOfCommands + bodyBytes.length;
  if (entitlements) {
    const command = commands[1];
    command.writeUInt32LE(0x1d, 0); command.writeUInt32LE(16, 4); command.writeUInt32LE(signatureOffset, 8); command.writeUInt32LE(signature.length, 12);
  }
  return Buffer.concat([header, ...commands, bodyBytes, signature]);
}

function fat(thin) {
  const header = Buffer.alloc(8 + 20);
  header.writeUInt32BE(0xcafebabe, 0); header.writeUInt32BE(1, 4);
  header.writeUInt32BE(0x0100000c, 8); header.writeUInt32BE(28, 16); header.writeUInt32BE(thin.length, 20);
  return Buffer.concat([header, thin]);
}

/** Minimal ZIP writer: stored for small entries, deflate for larger ones. */
function zip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content);
    const deflate = data.length > 64;
    const stored = deflate ? zlib.deflateRawSync(data) : data;
    const nameBytes = Buffer.from(name, 'utf8');
    const crc = zlib.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x800, 6); local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(stored.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x800, 8); central.writeUInt16LE(deflate ? 8 : 0, 10);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(stored.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBytes.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, stored);
    centrals.push(central, nameBytes);
    offset += local.length + nameBytes.length + stored.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const APP = 'Payload/Fixture.app';
// Split so the repository's release-content check does not mistake the test vector for a real key.
const PRIVATE_KEY_MARKER = ['-----BEGIN', 'PRIVATE KEY-----'].join(' ');

function dirtyIpa() {
  return zip({
    [`${APP}/Info.plist`]: DIRTY_INFO_BPLIST,
    [`${APP}/Fixture`]: machO({
      flags: MH_ALLOW_STACK_EXECUTION,
      entitlements: '<key>get-task-allow</key><true/><key>aps-environment</key><string>development</string>',
      body: '\0AKIAABCDEFGHIJKLMNOP\0http://api.legacy.example.jp/v1/login\0https://api-stg.example.jp/v2\0http://www.w3.org/2000/svg\0http://ocsp.apple.com/ocsp03\0http://go/deadlock\0',
    }),
    [`${APP}/config.json`]: `{"key":"${PRIVATE_KEY_MARKER}\\nMIIB","api":"https://10.0.0.5/api"}`,
    [`${APP}/certs/server.p12`]: Buffer.from([0x30, 0x82, 0x01]),
    [`${APP}/Frameworks/Sdk.framework/Sdk`]: Buffer.from('\0xoxb-1234567890-abcdefghij\0http://sdk.vendor.example.jp/\0', 'latin1'),
  });
}

function cleanIpa({ wrapFat = false, provisioning } = {}) {
  const binary = machO({ flags: MH_PIE, body: '\0___stack_chk_guard\0https://api.example.jp/v2\0' });
  const files = {
    [`${APP}/Info.plist`]: xmlPlist('<key>CFBundleIdentifier</key><string>jp.example.clean</string><key>CFBundleExecutable</key><string>Fixture</string><key>CFBundleName</key><string>Clean &amp; Safe</string>'),
    [`${APP}/Fixture`]: wrapFat ? fat(binary) : binary,
  };
  if (provisioning) files[`${APP}/embedded.mobileprovision`] = Buffer.concat([Buffer.from([0x30, 0x80, 0x06]), xmlPlist(`<key>Entitlements</key><dict>${provisioning}</dict>`), Buffer.from([0, 0])]);
  return zip(files);
}

const scan = (bytes) => scanIpaArchive(openZip(bytes, DEFAULT_IPA_SCAN_LIMITS), DEFAULT_IPA_SCAN_LIMITS);
const ids = (result) => result.findings.map((item) => item.id).sort();

test('plist: binary and XML property lists decode to the same shapes', () => {
  const binary = parsePlist(DIRTY_INFO_BPLIST, 64);
  assert.equal(binary.CFBundleIdentifier, 'jp.example.fixture');
  assert.equal(binary.CFBundleDisplayName, 'フィクスチャ');
  assert.equal(binary.CFBundleVersion, 34);
  assert.equal(binary.Ratio, 1.5);
  assert.equal(binary.NSAppTransportSecurity.NSAllowsArbitraryLoads, true);
  assert.deepEqual(binary.CFBundleURLTypes[0].CFBundleURLSchemes, ['fixtureapp']);
  const xml = parsePlist(xmlPlist('<key>a</key><string>x &lt; y &#x41;</string><key>b</key><array/><key>c</key><false/><key>d</key><data>AAE=</data>'), 64);
  assert.equal(xml.a, 'x < y A');
  assert.deepEqual(xml.b, []);
  assert.equal(xml.c, false);
  assert.deepEqual([...xml.d], [0, 1]);
  assert.throws(() => parsePlist(Buffer.from('<plist><dict><key>a</key><unknown/></dict></plist>'), 64), PlistError);
  assert.equal(parsePlist(Buffer.from('<?xml version="1.0"?><!-- <dict> --><plist><!-- a -- b --><string>ok</string></plist>'), 64), 'ok');
  for (const broken of ['<plist><string>x</string', '<plist><!-- open', '<plist><?pi']) assert.throws(() => parsePlist(Buffer.from(broken), 64), PlistError, broken);
  assert.throws(() => parsePlist(Buffer.from(`<plist>${'<array>'.repeat(5)}${'</array>'.repeat(5)}</plist>`), 3), PlistError);
  const embedded = extractEmbeddedXmlPlist(Buffer.concat([Buffer.from([1, 2, 3]), xmlPlist('<key>k</key><true/>'), Buffer.from([4])]));
  assert.equal(parsePlist(embedded, 64).k, true);
});

test('Mach-O: header flags, encryption marker, universal slices and signature entitlements', () => {
  const dirty = inspectMachO(machO({ flags: MH_ALLOW_STACK_EXECUTION, entitlements: '<key>get-task-allow</key><true/>' }));
  assert.equal(dirty.pie, false);
  assert.equal(dirty.allowStackExecution, true);
  assert.equal(dirty.encrypted, false);
  assert.equal(parsePlist(dirty.entitlementsXml, 64)['get-task-allow'], true);
  const clean = inspectMachO(fat(machO({ flags: MH_PIE, body: '___stack_chk_guard' })));
  assert.equal(clean.pie, true);
  assert.equal(clean.stackGuardSymbol, true);
  assert.equal(clean.entitlementsXml, undefined);
});

test('ZIP: rejects non-archives and entries that inflate beyond their declared size', () => {
  assert.throws(() => openZip(Buffer.from('not a zip file at all, just text padding'), DEFAULT_IPA_SCAN_LIMITS), ZipError);
  const bomb = zip({ 'big.txt': 'A'.repeat(4096) });
  const declared = bomb.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  bomb.writeUInt32LE(100, declared + 24);
  const archive = openZip(bomb, DEFAULT_IPA_SCAN_LIMITS);
  assert.throws(() => archive.read(archive.entries[0]), ZipError);
  const limited = openZip(zip({ 'big.txt': 'A'.repeat(4096) }), { ...DEFAULT_IPA_SCAN_LIMITS, maxEntryBytes: 1000 });
  assert.equal(limited.read(limited.entries[0]), undefined);
});

test('rules: a deliberately weak IPA reports each problem with MASVS and remediation', () => {
  const result = scan(dirtyIpa());
  assert.equal(result.app.bundleId, 'jp.example.fixture');
  assert.equal(result.entitlementsSource, 'signature');
  assert.deepEqual(ids(result), [
    'IPA-ATS-ARBITRARY-LOADS', 'IPA-ATS-INSECURE-DOMAIN', 'IPA-ATS-WEAK-TLS',
    'IPA-BINARY-EXEC-STACK', 'IPA-BINARY-NO-PIE', 'IPA-BINARY-NO-STACK-GUARD',
    'IPA-DEBUGGABLE', 'IPA-FILE-KEY-MATERIAL', 'IPA-FILE-SHARING',
    'IPA-HTTP-URL', 'IPA-NON-PRODUCTION-HOST', 'IPA-NON-PRODUCTION-HOST', 'IPA-PUSH-DEVELOPMENT',
    'IPA-SECRET-AWS-KEY', 'IPA-SECRET-PRIVATE-KEY', 'IPA-SECRET-SLACK-TOKEN', 'IPA-URL-SCHEME',
  ]);
  for (const item of result.findings) {
    assert.match(item.masvs.id, /^MASVS-/, item.id);
    assert.ok(item.remediation.length > 10, item.id);
  }
  assert.equal(result.findings[0].severity, 'critical');
  const http = result.findings.find((item) => item.id === 'IPA-HTTP-URL');
  assert.match(http.evidence, /api\.legacy\.example\.jp/);
  assert.doesNotMatch(http.evidence, /w3\.org|sdk\.vendor/);
  const aws = result.findings.find((item) => item.id === 'IPA-SECRET-AWS-KEY');
  assert.doesNotMatch(aws.evidence, /ABCDEFGHIJKLMNOP/, 'secrets are masked');
  assert.match(result.findings.find((item) => item.id === 'IPA-SECRET-SLACK-TOKEN').evidence, /フレームワーク/);
});

test('rules: a hardened IPA (universal binary) has no findings; provisioning entitlements are a fallback', () => {
  const clean = scan(cleanIpa({ wrapFat: true }));
  assert.equal(clean.app.name, 'Clean & Safe');
  assert.deepEqual(clean.findings, []);
  assert.equal(clean.entitlementsSource, 'none');
  const adhoc = scan(cleanIpa({ provisioning: '<key>aps-environment</key><string>development</string>' }));
  assert.equal(adhoc.entitlementsSource, 'provisioning');
  assert.deepEqual(ids(adhoc), ['IPA-PUSH-DEVELOPMENT']);
});

test('arguments: outputs, threshold and errors', () => {
  assert.deepEqual(parseIpaScanArguments(['app.ipa', '--json', 'r.json', '--fail-on', 'medium']), { ipaPath: 'app.ipa', outputs: { json: 'r.json' }, failOn: 'medium', help: false });
  for (const argv of [[], ['a.ipa', 'b.ipa'], ['a.ipa', '--fail-on', 'severe'], ['a.ipa', '--json'], ['a.ipa', '--unknown', 'x']]) {
    assert.throws(() => parseIpaScanArguments(argv), UsageError, argv.join(' '));
  }
});

test('CLI: writes every report format and sets the exit code', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wsh-ipa-cli-'));
  const dirty = path.join(dir, 'Dirty.ipa');
  const clean = path.join(dir, 'Clean.ipa');
  fs.writeFileSync(dirty, dirtyIpa());
  fs.writeFileSync(clean, cleanIpa());
  const out = (name) => path.join(dir, 'out', name);
  const failed = run(dirty, '--json', out('r.json'), '--markdown', out('r.md'), '--html', out('r.html'), '--sarif', out('r.sarif'));
  assert.equal(failed.status, 1, failed.stderr);
  assert.match(failed.stdout, /jp\.example\.fixture: .*critical 1, high 6, medium 3, low 5, info 2\)/);
  const report = JSON.parse(fs.readFileSync(out('r.json'), 'utf8'));
  assert.equal(report.ipa, 'Dirty.ipa');
  assert.match(report.runId, /^ipa-\d{14}$/);
  assert.match(fs.readFileSync(out('r.md'), 'utf8'), /\[MASVS-NETWORK\]\(https:\/\/mas\.owasp\.org/);
  assert.match(fs.readFileSync(out('r.html'), 'utf8'), /<h1>iOS App \(IPA\) Report<\/h1>/);
  const sarif = JSON.parse(fs.readFileSync(out('r.sarif'), 'utf8'));
  assert.equal(sarif.runs[0].tool.driver.name, 'Web Security Hub IPA Scan');
  assert.ok(sarif.runs[0].results.some((item) => item.ruleId === 'IPA-DEBUGGABLE' && item.level === 'error'));
  assert.equal(run(dirty, '--fail-on', 'none').status, 0);
  assert.equal(run(clean).status, 0);
  const notIpa = path.join(dir, 'notes.txt');
  fs.writeFileSync(notIpa, 'plain text');
  const error = run(notIpa);
  assert.equal(error.status, 2);
  assert.match(error.stderr, /ZIP/);
  const noPayload = path.join(dir, 'empty.ipa');
  fs.writeFileSync(noPayload, zip({ 'readme.txt': 'x' }));
  assert.match(run(noPayload).stderr, /Info\.plist/);
});

test('report store: scans an IPA on disk, saves four reports and rejects paths that are not IPA files', () => {
  const { createIpaReportStore, IPA_REPORT_FILES } = require('../core/generated/mobile/typed/ipa/ipaReportStore');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ipa-store-'));
  try {
    const ipaPath = path.join(root, 'Fixture.ipa');
    fs.writeFileSync(ipaPath, dirtyIpa());
    const store = createIpaReportStore({ reportRoot: path.join(root, 'reports') });
    const now = new Date('2026-12-23T01:02:03Z');
    const first = store.scanAndPersist(ipaPath, now);
    const second = store.scanAndPersist(ipaPath, now);
    assert.equal(first.report.runId, 'ipa-20261223010203');
    assert.equal(second.report.runId, 'ipa-20261223010203-2');
    assert.equal(first.ipa, 'Fixture.ipa');
    assert.equal(first.app.bundleId, 'jp.example.fixture');
    for (const file of Object.values(IPA_REPORT_FILES)) assert.ok(fs.existsSync(path.join(root, 'reports', first.report.runId, file)), file);
    assert.equal(first.report.urls.html, `/api/security/ipa-scans/${first.report.runId}/report.html`);
    const saved = JSON.parse(fs.readFileSync(path.join(root, 'reports', first.report.runId, IPA_REPORT_FILES.json), 'utf8'));
    assert.deepEqual(saved.findings.map((item) => item.id), first.findings.map((item) => item.id));
    assert.throws(() => store.scanAndPersist('Fixture.ipa'), /絶対パス/);
    assert.throws(() => store.scanAndPersist(path.join(root, 'notes.txt')), /\.ipa/);
    assert.throws(() => store.scanAndPersist(path.join(root, 'missing.ipa')), /見つかりません/);
    fs.mkdirSync(path.join(root, 'folder.ipa'));
    assert.throws(() => store.scanAndPersist(path.join(root, 'folder.ipa')), /見つかりません/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('IPA findings carry the values their English and French text needs', async () => {
  const { pathToFileURL } = require('node:url');
  const { findingText } = await import(pathToFileURL(path.join(__dirname, '../public/generated/security/sastMetadata.js')).href);
  const messages = (locale) => JSON.parse(fs.readFileSync(path.join(__dirname, '../public/i18n', `${locale}.json`), 'utf8'));
  const translator = (dictionary) => (key, values = {}) => (dictionary[key] || key).replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? `{${name}}`));
  const findings = scan(dirtyIpa()).findings;
  for (const locale of ['en', 'fr']) {
    const translate = translator(messages(locale));
    for (const item of findings) {
      for (const field of ['title', 'evidence', 'remediation']) {
        const shown = findingText(item, field, translate);
        if (/[\u3040-\u30ff]/.test(item[field])) assert.notEqual(shown, item[field], `${locale} ${item.id} ${field} fell back to the report text`);
        assert.doesNotMatch(shown, /\{\w+\}|[\u3040-\u30ff]/, `${locale} ${item.id} ${field}`);
      }
    }
  }
  const en = translator(messages('en'));
  const aws = findings.find((item) => item.id === 'IPA-SECRET-AWS-KEY');
  assert.equal(findingText(aws, 'evidence', en), '1 found: AKIA…(20)');
  assert.equal(findingText({ ...aws, textParams: undefined }, 'evidence', en), aws.evidence);
});
