import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalizeId,
  classifyLicense,
  tierOf,
  resolveLicense,
  classifyAll,
  summarize,
  sortByRisk,
  tokenizeExpression,
} from '../src/classify.js';
import { LICENSES, TIERS } from '../data/licenses.js';

test('tierOf: known permissive and copyleft ids', () => {
  assert.equal(tierOf('MIT'), 'permissive');
  assert.equal(tierOf('Apache-2.0'), 'permissive');
  assert.equal(tierOf('GPL-3.0-only'), 'strong-copyleft');
  assert.equal(tierOf('AGPL-3.0-only'), 'network-copyleft');
  assert.equal(tierOf('LGPL-3.0-only'), 'weak-copyleft');
  assert.equal(tierOf('MPL-2.0'), 'weak-copyleft');
  assert.equal(tierOf('BUSL-1.1'), 'proprietary');
  assert.equal(tierOf('Unlicense'), 'public-domain');
});

test('tierOf: unrecognized id is unknown', () => {
  assert.equal(tierOf('Totally-Made-Up-1.0'), 'unknown');
});

test('canonicalizeId: exact SPDX id passes through', () => {
  assert.equal(canonicalizeId('MIT'), 'MIT');
  assert.equal(canonicalizeId('Apache-2.0'), 'Apache-2.0');
});

test('canonicalizeId: case-insensitive match', () => {
  assert.equal(canonicalizeId('mit'), 'MIT');
  assert.equal(canonicalizeId('apache-2.0'), 'Apache-2.0');
});

test('canonicalizeId: common aliases', () => {
  assert.equal(canonicalizeId('Apache 2.0'), 'Apache-2.0');
  assert.equal(canonicalizeId('BSD'), 'BSD-3-Clause');
  assert.equal(canonicalizeId('Expat'), 'MIT');
  assert.equal(canonicalizeId('The Unlicense'), 'Unlicense');
});

test('canonicalizeId: deprecated GPL forms map to -only', () => {
  assert.equal(canonicalizeId('GPL-3.0'), 'GPL-3.0-only');
  assert.equal(canonicalizeId('GPL-2.0'), 'GPL-2.0-only');
  assert.equal(canonicalizeId('LGPL-2.1'), 'LGPL-2.1-only');
  assert.equal(canonicalizeId('AGPL-3.0'), 'AGPL-3.0-only');
});

test('canonicalizeId: empty / non-string returns empty', () => {
  assert.equal(canonicalizeId(''), '');
  assert.equal(canonicalizeId(null), '');
  assert.equal(canonicalizeId(undefined), '');
});

test('classifyLicense: empty string is unlicensed', () => {
  const r = classifyLicense('');
  assert.equal(r.tier, 'unlicensed');
});

test('classifyLicense: UNLICENSED marker', () => {
  assert.equal(classifyLicense('UNLICENSED').tier, 'unlicensed');
  assert.equal(classifyLicense('private').tier, 'unlicensed');
});

test('classifyLicense: simple MIT', () => {
  const r = classifyLicense('MIT');
  assert.equal(r.tier, 'permissive');
  assert.equal(r.choice, 'single');
  assert.deepEqual(r.ids, ['MIT']);
});

test('classifyLicense: strong copyleft GPL', () => {
  assert.equal(classifyLicense('GPL-3.0-only').tier, 'strong-copyleft');
});

test('classifyLicense: OR expression picks the safest tier', () => {
  const r = classifyLicense('MIT OR GPL-2.0-only');
  assert.equal(r.tier, 'permissive');
  assert.equal(r.choice, 'or');
});

test('classifyLicense: OR of two copyleft picks the less risky', () => {
  const r = classifyLicense('LGPL-3.0-only OR GPL-3.0-only');
  assert.equal(r.tier, 'weak-copyleft');
});

test('classifyLicense: AND expression picks the riskiest tier', () => {
  const r = classifyLicense('MIT AND GPL-3.0-only');
  assert.equal(r.tier, 'strong-copyleft');
  assert.equal(r.choice, 'and');
});

test('classifyLicense: AND of permissive stays permissive', () => {
  const r = classifyLicense('MIT AND Apache-2.0');
  assert.equal(r.tier, 'permissive');
});

test('classifyLicense: parenthesized expression', () => {
  const r = classifyLicense('(MIT OR Apache-2.0)');
  assert.equal(r.tier, 'permissive');
});

test('classifyLicense: WITH exception ignores the exception operand', () => {
  const r = classifyLicense('GPL-2.0-only WITH Classpath-exception-2.0');
  assert.equal(r.tier, 'strong-copyleft');
});

test('classifyLicense: plus suffix treated as or-later', () => {
  const r = classifyLicense('GPL-2.0+');
  assert.equal(r.tier, 'strong-copyleft');
});

test('classifyLicense: family heuristic for unlisted AGPL string', () => {
  const r = classifyLicense('AGPL-9.9-weird');
  assert.equal(r.tier, 'network-copyleft');
});

test('classifyLicense: unknown proprietary string via heuristic', () => {
  assert.equal(classifyLicense('SSPL-9.0').tier, 'proprietary');
});

test('classifyLicense: truly unknown string', () => {
  const r = classifyLicense('SEE LICENSE IN LICENSE.txt');
  assert.equal(r.tier, 'unknown');
});

test('tokenizeExpression: splits on parens and whitespace', () => {
  assert.deepEqual(tokenizeExpression('(MIT OR Apache-2.0)'), ['MIT', 'OR', 'Apache-2.0']);
});

test('resolveLicense: npm entry with declared license', () => {
  const r = resolveLicense({ name: 'lodash', ecosystem: 'npm', declaredLicense: 'MIT' });
  assert.equal(r.tier, 'permissive');
  assert.equal(r.resolvedFrom, 'declared');
  assert.equal(r.license, 'MIT');
});

test('resolveLicense: pip entry resolves from bundled cache', () => {
  const r = resolveLicense({ name: 'django', ecosystem: 'pip' });
  assert.equal(r.tier, 'permissive');
  assert.equal(r.resolvedFrom, 'pypi-cache');
});

test('resolveLicense: pip GPL driver flagged strong-copyleft', () => {
  const r = resolveLicense({ name: 'mysqlclient', ecosystem: 'pip' });
  assert.equal(r.tier, 'strong-copyleft');
});

test('resolveLicense: pip LGPL driver flagged weak-copyleft', () => {
  const r = resolveLicense({ name: 'psycopg2-binary', ecosystem: 'pip' });
  assert.equal(r.tier, 'weak-copyleft');
});

test('resolveLicense: unknown pip package is unresolved/unlicensed', () => {
  const r = resolveLicense({ name: 'zzz-nonexistent-pkg', ecosystem: 'pip' });
  assert.equal(r.resolvedFrom, 'unresolved');
  assert.equal(r.tier, 'unlicensed');
});

test('resolveLicense: npm entry with no declared license is unresolved', () => {
  const r = resolveLicense({ name: 'mystery', ecosystem: 'npm' });
  assert.equal(r.resolvedFrom, 'unresolved');
  assert.equal(r.tier, 'unlicensed');
});

test('resolveLicense: attaches tierMeta', () => {
  const r = resolveLicense({ name: 'x', ecosystem: 'npm', declaredLicense: 'MIT' });
  assert.equal(r.tierMeta, TIERS.permissive);
});

test('classifyAll: maps a list', () => {
  const out = classifyAll([
    { name: 'a', ecosystem: 'npm', declaredLicense: 'MIT' },
    { name: 'b', ecosystem: 'npm', declaredLicense: 'GPL-3.0-only' },
  ]);
  assert.equal(out.length, 2);
  assert.equal(out[1].tier, 'strong-copyleft');
});

test('summarize: verdict blocked when strong copyleft present', () => {
  const results = classifyAll([{ name: 'a', ecosystem: 'npm', declaredLicense: 'GPL-3.0-only' }]);
  const s = summarize(results);
  assert.equal(s.verdict, 'blocked');
  assert.equal(s.counts['strong-copyleft'], 1);
});

test('summarize: verdict caution for weak copyleft only', () => {
  const results = classifyAll([{ name: 'a', ecosystem: 'npm', declaredLicense: 'LGPL-3.0-only' }]);
  assert.equal(summarize(results).verdict, 'caution');
});

test('summarize: verdict clear for all permissive', () => {
  const results = classifyAll([
    { name: 'a', ecosystem: 'npm', declaredLicense: 'MIT' },
    { name: 'b', ecosystem: 'npm', declaredLicense: 'Apache-2.0' },
  ]);
  assert.equal(summarize(results).verdict, 'clear');
});

test('summarize: AGPL forces blocked verdict', () => {
  const results = classifyAll([{ name: 'a', ecosystem: 'npm', declaredLicense: 'AGPL-3.0-only' }]);
  assert.equal(summarize(results).verdict, 'blocked');
});

test('summarize: total counts all entries', () => {
  const results = classifyAll([
    { name: 'a', ecosystem: 'npm', declaredLicense: 'MIT' },
    { name: 'b', ecosystem: 'npm', declaredLicense: 'ISC' },
    { name: 'c', ecosystem: 'npm', declaredLicense: 'MIT' },
  ]);
  assert.equal(summarize(results).total, 3);
});

test('sortByRisk: riskiest first, then alphabetical', () => {
  const results = classifyAll([
    { name: 'zeta', ecosystem: 'npm', declaredLicense: 'MIT' },
    { name: 'alpha', ecosystem: 'npm', declaredLicense: 'GPL-3.0-only' },
    { name: 'beta', ecosystem: 'npm', declaredLicense: 'MIT' },
  ]);
  const sorted = sortByRisk(results);
  assert.equal(sorted[0].name, 'alpha'); // strong-copyleft first
  assert.equal(sorted[1].name, 'beta'); // permissive, alpha order
  assert.equal(sorted[2].name, 'zeta');
});

test('every license entry has a valid tier', () => {
  for (const [id, entry] of Object.entries(LICENSES)) {
    assert.ok(TIERS[entry.tier], `license ${id} has unknown tier ${entry.tier}`);
    assert.equal(typeof entry.name, 'string');
  }
});

test('database includes 60+ licenses', () => {
  assert.ok(Object.keys(LICENSES).length >= 60);
});
