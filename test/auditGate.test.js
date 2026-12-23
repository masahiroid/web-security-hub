'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluate, auditArguments, ACCEPTED } = require('../scripts/audit-gate');

const rule = { advisory: 'GHSA-aaaa', path: 'node_modules/a/node_modules/b', expires: '2026-12-31' };
const report = (nodes, id = 'GHSA-aaaa') => ({ vulnerabilities: { b: { nodes, via: [{ name: 'b', url: `https://github.com/advisories/${id}` }, 'parent'] } } });

test('an accepted advisory in its accepted path passes until it expires', () => {
  assert.equal(evaluate(report([rule.path]), [rule], '2026-12-31').rejected.length, 0);
  const late = evaluate(report([rule.path]), [rule], '2027-01-01');
  assert.equal(late.rejected.length, 1);
  assert.equal(late.rejected[0].expired, true);
});

test('the same advisory in another path, or another advisory, is rejected', () => {
  assert.equal(evaluate(report(['node_modules/b']), [rule], '2026-11-01').rejected.length, 1);
  assert.equal(evaluate(report([rule.path], 'GHSA-bbbb'), [rule], '2026-11-01').rejected.length, 1);
});

test('--omit=dev audits production dependencies only; other options are refused', () => {
  assert.deepEqual(auditArguments([]), ['audit', '--json']);
  assert.deepEqual(auditArguments(['--omit=dev']), ['audit', '--omit=dev', '--json']);
  assert.throws(() => auditArguments(['--force']), /Unknown option/);
});

test('every accepted advisory names one path, a reason and an expiry date', () => {
  for (const entry of ACCEPTED) {
    assert.match(entry.advisory, /^GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/);
    assert.match(entry.path, /^node_modules\//);
    assert.match(entry.expires, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(entry.reason.length > 20);
  }
});
