import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  csvEscape,
  toCSV,
  toJSONReport,
  toMarkdown,
  groupByTier,
  verdictHeadline,
} from '../src/report.js';
import { classifyAll, summarize } from '../src/classify.js';

function sample() {
  return classifyAll([
    { name: 'lodash', version: '4.17.21', ecosystem: 'npm', group: 'dependencies', declaredLicense: 'MIT' },
    { name: 'gpl-lib', version: '1.0.0', ecosystem: 'npm', group: 'dependencies', declaredLicense: 'GPL-3.0-only' },
    { name: 'weird, name', version: '1', ecosystem: 'npm', group: 'dependencies', declaredLicense: 'ISC' },
  ]);
}

test('csvEscape: leaves simple values untouched', () => {
  assert.equal(csvEscape('MIT'), 'MIT');
  assert.equal(csvEscape('4.17.21'), '4.17.21');
});

test('csvEscape: quotes and doubles internal quotes', () => {
  assert.equal(csvEscape('a"b'), '"a""b"');
});

test('csvEscape: quotes values with commas', () => {
  assert.equal(csvEscape('a,b'), '"a,b"');
});

test('csvEscape: quotes values with newlines', () => {
  assert.equal(csvEscape('a\nb'), '"a\nb"');
});

test('csvEscape: null/undefined become empty', () => {
  assert.equal(csvEscape(null), '');
  assert.equal(csvEscape(undefined), '');
});

test('csvEscape: neutralizes spreadsheet formula injection', () => {
  // Leading =, +, -, @ get an apostrophe prefix so spreadsheets treat them as text.
  assert.equal(csvEscape('=1+1'), "'=1+1");
  assert.equal(csvEscape('+cmd'), "'+cmd");
  assert.equal(csvEscape('-2+3'), "'-2+3");
  assert.equal(csvEscape('@SUM(A1)'), "'@SUM(A1)");
  // Formula content that ALSO needs quoting stays quoted.
  assert.equal(csvEscape('=HYPERLINK("x","y")'), '"\'=HYPERLINK(""x"",""y"")"');
});

test('toCSV: a malicious license string cannot inject a formula', () => {
  const rows = classifyAll([
    { name: 'x', version: '1', ecosystem: 'npm', group: 'dependencies', declaredLicense: '=cmd|calc' },
  ]);
  const csv = toCSV(rows);
  // The license cell must not begin a formula token unescaped.
  assert.ok(!/,=cmd/.test(csv));
});

test('toCSV: has header row', () => {
  const csv = toCSV(sample());
  const first = csv.split('\n')[0];
  assert.equal(first, 'name,version,ecosystem,group,license,tier,risk,resolvedFrom,relation');
});

test('toCSV: row count matches entries plus header plus trailing newline', () => {
  const csv = toCSV(sample());
  const lines = csv.split('\n');
  // header + 3 rows + trailing empty (from final \n)
  assert.equal(lines.length, 5);
  assert.equal(lines[4], '');
});

test('toCSV: escapes a name containing a comma', () => {
  const csv = toCSV(sample());
  assert.ok(csv.includes('"weird, name"'));
});

test('toCSV: includes human risk label', () => {
  const csv = toCSV(sample());
  assert.ok(csv.includes('Strong copyleft'));
  assert.ok(csv.includes('Permissive'));
});

test('toJSONReport: shape and counts', () => {
  const results = sample();
  const rep = toJSONReport(results, summarize(results));
  assert.equal(rep.generatedBy, 'LicenseGuard');
  assert.equal(rep.total, 3);
  assert.equal(rep.dependencies.length, 3);
  assert.equal(rep.verdict, 'blocked');
  assert.equal(rep.dependencies[0].name, 'lodash');
});

test('toJSONReport: is JSON-serializable', () => {
  const results = sample();
  const rep = toJSONReport(results, summarize(results));
  assert.doesNotThrow(() => JSON.stringify(rep));
});

test('toMarkdown: contains a table header and verdict', () => {
  const results = sample();
  const md = toMarkdown(results, summarize(results));
  assert.ok(md.includes('# LicenseGuard report'));
  assert.ok(md.includes('| Package | Version | License | Risk |'));
  assert.ok(md.includes('Blocked'));
  assert.ok(md.includes('lodash'));
});

test('toMarkdown: escapes pipe characters in cells', () => {
  const results = classifyAll([
    { name: 'pipe|name', ecosystem: 'npm', declaredLicense: 'MIT' },
  ]);
  const md = toMarkdown(results, summarize(results));
  assert.ok(md.includes('pipe\\|name'));
});

test('toMarkdown: clear verdict wording', () => {
  const results = classifyAll([{ name: 'a', ecosystem: 'npm', declaredLicense: 'MIT' }]);
  const md = toMarkdown(results, summarize(results));
  assert.ok(md.includes('Clear'));
});

test('groupByTier: groups riskiest-first and drops empties', () => {
  const groups = groupByTier(sample());
  assert.ok(groups.length >= 2);
  assert.equal(groups[0].tier, 'strong-copyleft');
  assert.equal(groups[0].items.length, 1);
  // no empty groups
  for (const g of groups) assert.ok(g.items.length > 0);
});

test('verdictHeadline: all four states', () => {
  assert.match(verdictHeadline({ verdict: 'clear' }), /clear/i);
  assert.match(verdictHeadline({ verdict: 'caution' }), /review/i);
  assert.match(verdictHeadline({ verdict: 'blocked' }), /risk/i);
  assert.match(verdictHeadline({}), /no dependencies/i);
});
