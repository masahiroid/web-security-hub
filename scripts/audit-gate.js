'use strict';
// Dependency audit gate. Production dependencies must be clean; the full tree
// (including development tools) fails on any advisory except the narrowly
// scoped, expiring exceptions below. Anything new, at any severity, fails.
const { spawnSync } = require('child_process');

/**
 * Accepted advisories. Each entry names one advisory in one install path and
 * stops being accepted on `expires`, so it cannot be forgotten.
 */
// Add entries as { advisory, path, expires: 'YYYY-MM-DD', reason } only when an
// advisory cannot be removed by an update or override.
const DOMUTILS_REASON = 'Fixed only in domutils 4.1, which breaks cheerio 1.2 (cheerio-select 2.1 needs css-select 5 / domutils 3). '
  + 'Reached through webdriverio -> cheerio, used only by webdriverio getHTML(), which this project does not call. '
  + 'Remove when cheerio ships a domutils 4 compatible release.';
const ACCEPTED = [
  'GHSA-42h4-gpjh-8xhf', 'GHSA-5pwf-qwq7-cwxj', 'GHSA-67qx-9g9r-35qr',
  'GHSA-f3vc-4w2g-4762', 'GHSA-pvqx-4ghw-x6gp', 'GHSA-qx47-vpjg-465w',
].map((advisory) => ({ advisory, path: 'node_modules/domutils', expires: '2027-02-03', reason: DOMUTILS_REASON }));


/** Returns advisory findings (advisory id + install path) from `npm audit --json` output. */
function findings(report) {
  const out = [];
  for (const vulnerability of Object.values(report.vulnerabilities || {})) {
    for (const via of vulnerability.via || []) {
      if (typeof via === 'string') continue;
      const advisory = String(via.url || '').split('/').pop() || String(via.source);
      for (const nodePath of vulnerability.nodes || []) out.push({ advisory, path: nodePath, name: via.name });
    }
  }
  return out;
}

/** Splits findings into rejected ones and accepted ones, honouring expiry. */
function evaluate(report, accepted, today) {
  const rejected = [];
  const used = [];
  for (const item of findings(report)) {
    const rule = accepted.find(entry => entry.advisory === item.advisory && entry.path === item.path);
    if (rule && today <= rule.expires) used.push({ ...item, expires: rule.expires });
    else rejected.push({ ...item, expired: Boolean(rule) });
  }
  return { rejected, used };
}

/** `--omit=dev` audits production dependencies only, as `npm audit --omit=dev` does. */
function auditArguments(argv) {
  const unknown = argv.filter((argument) => argument !== '--omit=dev');
  if (unknown.length) throw new Error(`Unknown option: ${unknown.join(' ')}`);
  return argv.includes('--omit=dev') ? ['audit', '--omit=dev', '--json'] : ['audit', '--json'];
}

function main(argv = process.argv.slice(2)) {
  let args;
  try { args = auditArguments(argv); } catch (error) { console.error(error.message); return 2; }
  const run = spawnSync('npm', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, shell: process.platform === 'win32' });
  let report;
  try { report = JSON.parse(run.stdout); } catch { console.error('Could not read the audit report.'); return 2; }
  if (report.error) { console.error(`Audit failed: ${report.error.summary || report.error.code}`); return 2; }
  const { rejected, used } = evaluate(report, ACCEPTED, new Date().toISOString().slice(0, 10));
  for (const item of used) console.log(`Accepted until ${item.expires}: ${item.advisory} at ${item.path}`);
  for (const item of rejected) console.error(`${item.expired ? 'Expired exception' : 'Advisory'}: ${item.advisory} (${item.name}) at ${item.path}`);
  return rejected.length ? 1 : 0;
}

if (require.main === module) process.exit(main());
module.exports = { findings, evaluate, auditArguments, ACCEPTED };
