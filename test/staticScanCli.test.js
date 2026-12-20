'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  parseStaticScanArguments, countAtOrAbove, prefixSarifUris, normalizeUriPrefix, UsageError,
  EXIT_OK, EXIT_FINDINGS, EXIT_ERROR, DEFAULT_FAIL_ON,
} = require('../core/generated/security/typed/staticScanCli');

const cli = path.join(__dirname, '..', 'core', 'cli', 'staticScan.js');
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });

function project() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wsh-static-cli-'));
  fs.mkdirSync(path.join(root, 'app'));
  fs.writeFileSync(path.join(root, 'app', 'handler.js'), 'const input = request.body.code;\neval(input);\n');
  fs.writeFileSync(path.join(root, 'app', 'clean.js'), 'module.exports = (a, b) => a + b;\n');
  return root;
}

test('arguments: outputs, threshold, prefix and errors', () => {
  const parsed = parseStaticScanArguments(['src', '--sarif', 'out.sarif', '--json', 'r.json', '--fail-on', 'medium', '--uri-prefix', './web/']);
  assert.deepEqual(parsed, { sourceDir: 'src', outputs: { sarif: 'out.sarif', json: 'r.json' }, failOn: 'medium', uriPrefix: 'web', help: false });
  assert.equal(parseStaticScanArguments(['src']).failOn, DEFAULT_FAIL_ON);
  assert.equal(parseStaticScanArguments(['--help']).help, true);
  for (const argv of [[], ['a', 'b'], ['src', '--fail-on', 'severe'], ['src', '--sarif'], ['src', '--unknown', 'x'], ['src', '--uri-prefix', '../outside']]) {
    assert.throws(() => parseStaticScanArguments(argv), UsageError, argv.join(' '));
  }
  assert.equal(normalizeUriPrefix('a\\b//c/'), 'a/b/c');
});

test('threshold counts findings at or above the chosen severity', () => {
  const summary = { critical: 1, high: 2, medium: 3, low: 4, info: 5 };
  assert.equal(countAtOrAbove(summary, 'critical'), 1);
  assert.equal(countAtOrAbove(summary, 'high'), 3);
  assert.equal(countAtOrAbove(summary, 'info'), 15);
  assert.equal(countAtOrAbove(summary, 'none'), 0);
  assert.equal(countAtOrAbove({}, 'low'), 0);
});

test('SARIF paths gain the repository folder without changing the input', () => {
  const sarif = { runs: [{ results: [{ locations: [{ physicalLocation: { artifactLocation: { uri: 'a%20b.js' } } }] }] }] };
  const prefixed = prefixSarifUris(sarif, 'my app/src');
  assert.equal(prefixed.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri, 'my%20app/src/a%20b.js');
  assert.equal(sarif.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri, 'a%20b.js');
  assert.equal(prefixSarifUris(sarif, ''), sarif);
});

test('command scans a folder, writes reports and sets the exit code', () => {
  const root = project();
  const out = path.join(root, 'out');
  const result = run(path.join(root, 'app'), '--sarif', path.join(out, 'r.sarif'), '--json', path.join(out, 'r.json'), '--markdown', path.join(out, 'r.md'), '--html', path.join(out, 'r.html'), '--uri-prefix', 'app');
  assert.equal(result.status, EXIT_FINDINGS, result.stderr);
  assert.match(result.stdout, /Scanned 2 files: 1 findings/);
  const sarif = JSON.parse(fs.readFileSync(path.join(out, 'r.sarif'), 'utf8'));
  assert.equal(sarif.version, '2.1.0');
  assert.equal(sarif.runs[0].results[0].ruleId, 'SAST-DANGEROUS-EVAL');
  assert.equal(sarif.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri, 'app/handler.js');
  assert.equal(JSON.parse(fs.readFileSync(path.join(out, 'r.json'), 'utf8')).findings.length, 1);
  assert.match(fs.readFileSync(path.join(out, 'r.md'), 'utf8'), /SAST-DANGEROUS-EVAL/);
  assert.match(fs.readFileSync(path.join(out, 'r.html'), 'utf8'), /^<!doctype html>/);
  assert.equal(run(path.join(root, 'app'), '--fail-on', 'none').status, EXIT_OK);
  assert.equal(run(path.join(root, 'app'), '--fail-on', 'critical').status, EXIT_OK);
});

test('command reports usage and unreadable folders as errors', () => {
  const usage = run();
  assert.equal(usage.status, EXIT_ERROR);
  assert.match(usage.stderr, /Usage: static-scan/);
  assert.equal(run('--help').status, EXIT_OK);
  assert.equal(run(path.join(os.tmpdir(), 'wsh-missing-folder-for-test')).status, EXIT_ERROR);
});
