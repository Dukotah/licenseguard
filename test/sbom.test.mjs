import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toSPDX, toCycloneDX, toNotice, toCSV, toJSONReport } from '../src/report.js';
import { classifyAll, summarize } from '../src/classify.js';

function sample() {
  return classifyAll([
    { name: 'react', declaredLicense: 'MIT', version: '18.2.0', ecosystem: 'npm', group: 'dependencies' },
    { name: 'some-gpl', declaredLicense: 'GPL-3.0-only', version: '1.0.0', ecosystem: 'npm', group: 'dependencies' },
    { name: 'mystery', declaredLicense: '', version: '', ecosystem: 'npm', group: 'dependencies' },
  ]);
}

// ── SPDX ─────────────────────────────────────────────────────────────────────
test('toSPDX: emits a valid SPDX-2.3 header', () => {
  const doc = toSPDX(sample(), summarize(sample()));
  assert.match(doc, /SPDXVersion: SPDX-2\.3/);
  assert.match(doc, /SPDXID: SPDXRef-DOCUMENT/);
  assert.match(doc, /DataLicense: CC0-1\.0/);
});

test('toSPDX: one package block per dependency with a DESCRIBES relationship', () => {
  const doc = toSPDX(sample(), summarize(sample()));
  const pkgCount = (doc.match(/^PackageName:/gm) || []).length;
  assert.equal(pkgCount, 3);
  assert.match(doc, /Relationship: SPDXRef-DOCUMENT DESCRIBES SPDXRef-Package-/);
});

test('toSPDX: known license concluded, unknown → NOASSERTION', () => {
  const doc = toSPDX(sample(), summarize(sample()));
  assert.match(doc, /PackageLicenseConcluded: MIT/);
  assert.match(doc, /PackageLicenseConcluded: GPL-3\.0-only/);
  assert.match(doc, /PackageLicenseConcluded: NOASSERTION/); // mystery
});

// ── CycloneDX ────────────────────────────────────────────────────────────────
test('toCycloneDX: correct envelope + component count', () => {
  const bom = toCycloneDX(sample(), summarize(sample()));
  assert.equal(bom.bomFormat, 'CycloneDX');
  assert.equal(bom.specVersion, '1.5');
  assert.equal(bom.components.length, 3);
  assert.ok(JSON.stringify(bom).length > 0); // serializable
});

test('toCycloneDX: components carry purl + spdx license id', () => {
  const bom = toCycloneDX(sample(), summarize(sample()));
  const react = bom.components.find((c) => c.name === 'react');
  assert.equal(react.purl, 'pkg:npm/react@18.2.0');
  assert.equal(react.licenses[0].license.id, 'MIT');
});

test('toCycloneDX: pip purl type + scoped npm namespace', () => {
  const results = classifyAll([
    { name: 'django', declaredLicense: 'BSD-3-Clause', version: '4.2', ecosystem: 'pip', group: 'dependencies' },
    { name: '@scope/pkg', declaredLicense: 'MIT', version: '1.0', ecosystem: 'npm', group: 'dependencies' },
  ]);
  const bom = toCycloneDX(results, summarize(results));
  assert.equal(bom.components.find((c) => c.name === 'django').purl, 'pkg:pypi/django@4.2');
  assert.equal(bom.components.find((c) => c.name === '@scope/pkg').purl, 'pkg:npm/%40scope/pkg@1.0');
});

// ── NOTICE ───────────────────────────────────────────────────────────────────
test('toNotice: groups packages under each license', () => {
  const results = classifyAll([
    { name: 'react', declaredLicense: 'MIT', ecosystem: 'npm', group: 'dependencies' },
    { name: 'redux', declaredLicense: 'MIT', ecosystem: 'npm', group: 'dependencies' },
    { name: 'rxjs', declaredLicense: 'Apache-2.0', ecosystem: 'npm', group: 'dependencies' },
  ]);
  const notice = toNotice(results);
  assert.match(notice, /License: MIT/);
  assert.match(notice, /License: Apache-2\.0/);
  assert.match(notice, /- react/);
  assert.match(notice, /- redux/);
  assert.match(notice, /THIRD-PARTY SOFTWARE NOTICES/);
});

// ── relation columns flow through CSV / JSON ─────────────────────────────────
test('toCSV: relation column populated when direct flag present', () => {
  const results = classifyAll([
    { name: 'a', declaredLicense: 'MIT', ecosystem: 'npm', group: 'dependencies' },
  ]);
  results[0].direct = false; // simulate a transitive result
  const csv = toCSV(results);
  assert.match(csv.split('\n')[1], /transitive$/);
});

test('toJSONReport: carries dataAsOf and relation', () => {
  const results = classifyAll([
    { name: 'a', declaredLicense: 'MIT', ecosystem: 'npm', group: 'dependencies' },
  ]);
  results[0].direct = true;
  const rep = toJSONReport(results, summarize(results));
  assert.match(rep.dataAsOf, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(rep.dependencies[0].relation, 'direct');
});
