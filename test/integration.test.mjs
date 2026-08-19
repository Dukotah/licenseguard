import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseManifest } from '../src/parse.js';
import { classifyAll, summarize, sortByRisk } from '../src/classify.js';
import { toCSV } from '../src/report.js';
import { EXAMPLES } from '../data/examples.js';

function run(text, hint) {
  const parsed = parseManifest(text, hint);
  const results = classifyAll(parsed.entries);
  return { parsed, results, summary: summarize(results) };
}

test('end-to-end: clean npm package.json resolves via the npm cache and is clear', () => {
  const ex = EXAMPLES['npm-clean'];
  const { results, summary } = run(ex.text, ex.format);
  assert.ok(results.length >= 6);
  // A plain package.json carries no license fields, so we resolve each npm
  // package name against the bundled npm license cache. This example is
  // "all permissive" — the verdict MUST be clear.
  assert.equal(summary.verdict, 'clear');
  const byName = Object.fromEntries(results.map((r) => [r.name, r]));
  assert.equal(byName['react'].tier, 'permissive');
  assert.equal(byName['react'].resolvedFrom, 'npm-cache');
  assert.equal(byName['react'].license, 'MIT');
  assert.equal(byName['typescript'].license, 'Apache-2.0');
  // Every package should have been resolved (none left as bare unlicensed).
  assert.ok(results.every((r) => r.tier === 'permissive'));
});

test('end-to-end: a plain package.json with a GPL npm dep is flagged blocked', () => {
  const text = JSON.stringify({
    name: 'app',
    dependencies: { react: '^18.0.0', ghostscript4js: '^3.2.0' },
  });
  const { results, summary } = run(text, 'package-json');
  assert.equal(summary.verdict, 'blocked');
  const byName = Object.fromEntries(results.map((r) => [r.name, r]));
  assert.equal(byName['ghostscript4js'].tier, 'strong-copyleft');
  assert.equal(byName['react'].tier, 'permissive');
});

test('end-to-end: an unknown npm package name stays unresolved (not falsely safe)', () => {
  const text = JSON.stringify({ dependencies: { 'my-private-unlisted-pkg-xyz': '1.0.0' } });
  const { results } = run(text, 'package-json');
  assert.equal(results[0].resolvedFrom, 'unresolved');
  assert.equal(results[0].tier, 'unlicensed');
});

test('end-to-end: risky npm lock flags GPL and AGPL', () => {
  const ex = EXAMPLES['npm-risky'];
  const { results, summary } = run(ex.text, ex.format);
  assert.equal(summary.verdict, 'blocked');
  const byName = Object.fromEntries(results.map((r) => [r.name, r]));
  assert.equal(byName['some-gpl-lib'].tier, 'strong-copyleft');
  assert.equal(byName['network-tool'].tier, 'network-copyleft');
  assert.equal(byName['lodash'].tier, 'permissive');
  assert.equal(byName['dual-licensed'].tier, 'permissive'); // MIT OR GPL → MIT
  assert.equal(byName['private-thing'].tier, 'unlicensed');
  assert.equal(byName['mystery-pkg'].tier, 'unknown');
});

test('end-to-end: risky npm — AND expression is permissive when both permissive', () => {
  const ex = EXAMPLES['npm-risky'];
  const { results } = run(ex.text, ex.format);
  const canvas = results.find((r) => r.name === 'canvas');
  assert.equal(canvas.tier, 'permissive'); // MIT AND Apache-2.0
});

test('end-to-end: clean pip example resolves via cache', () => {
  const ex = EXAMPLES['pip-clean'];
  const { results } = run(ex.text, ex.format);
  const byName = Object.fromEntries(results.map((r) => [r.name.toLowerCase(), r]));
  assert.equal(byName['fastapi'].tier, 'permissive');
  assert.equal(byName['sqlalchemy'].tier, 'permissive');
  assert.equal(byName['uvicorn'].resolvedFrom, 'pypi-cache');
});

test('end-to-end: risky pip example flags GPL drivers', () => {
  const ex = EXAMPLES['pip-risky'];
  const { results, summary } = run(ex.text, ex.format);
  assert.equal(summary.verdict, 'blocked');
  const byName = Object.fromEntries(results.map((r) => [r.name.toLowerCase(), r]));
  assert.equal(byName['mysqlclient'].tier, 'strong-copyleft');
  assert.equal(byName['pyqt5'].tier, 'strong-copyleft');
  assert.equal(byName['psycopg2-binary'].tier, 'weak-copyleft');
  assert.equal(byName['obscure-internal-pkg'].tier, 'unlicensed');
});

test('end-to-end: CSV export round-trips the risky lock without throwing', () => {
  const ex = EXAMPLES['npm-risky'];
  const { results } = run(ex.text, ex.format);
  const csv = toCSV(sortByRisk(results));
  assert.ok(csv.startsWith('name,version'));
  assert.ok(csv.includes('some-gpl-lib'));
  assert.ok(csv.includes('AGPL-3.0-or-later'));
});

test('end-to-end: sortByRisk puts blocking licenses at the top', () => {
  const ex = EXAMPLES['npm-risky'];
  const { results } = run(ex.text, ex.format);
  const sorted = sortByRisk(results);
  assert.ok(['strong-copyleft', 'network-copyleft', 'proprietary'].includes(sorted[0].tier));
  assert.equal(sorted[sorted.length - 1].tier, 'permissive');
});

test('end-to-end: all example manifests parse with no error', () => {
  for (const [key, ex] of Object.entries(EXAMPLES)) {
    const parsed = parseManifest(ex.text, ex.format);
    assert.equal(parsed.error, null, `example ${key} should parse cleanly`);
    assert.ok(parsed.entries.length > 0, `example ${key} should have entries`);
  }
});
