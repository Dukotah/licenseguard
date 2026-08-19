import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectFormat,
  parsePackageJson,
  parsePackageLock,
  parseRequirements,
  parseManifest,
  normalizeLicenseField,
  NPM_GROUPS,
} from '../src/parse.js';

test('detectFormat: package.json with dependencies', () => {
  assert.equal(detectFormat('{"dependencies":{"a":"1"}}'), 'package-json');
});

test('detectFormat: package.json with only name', () => {
  assert.equal(detectFormat('{"name":"x","version":"1"}'), 'package-json');
});

test('detectFormat: package-lock via lockfileVersion', () => {
  assert.equal(detectFormat('{"lockfileVersion":3,"packages":{}}'), 'package-lock');
});

test('detectFormat: requirements for plain text', () => {
  assert.equal(detectFormat('flask==2.0\nrequests'), 'requirements');
});

test('detectFormat: empty string is unknown', () => {
  assert.equal(detectFormat('   '), 'unknown');
  assert.equal(detectFormat(''), 'unknown');
});

test('detectFormat: non-string is unknown', () => {
  assert.equal(detectFormat(null), 'unknown');
  assert.equal(detectFormat(42), 'unknown');
});

test('detectFormat: malformed JSON object is unknown', () => {
  assert.equal(detectFormat('{ not valid json '), 'unknown');
});

test('parsePackageJson: reads all four groups', () => {
  const txt = JSON.stringify({
    dependencies: { a: '^1.0.0' },
    devDependencies: { b: '2.0.0' },
    peerDependencies: { c: '*' },
    optionalDependencies: { d: '~3' },
  });
  const out = parsePackageJson(txt);
  assert.equal(out.length, 4);
  assert.deepEqual(
    out.map((e) => e.name),
    ['a', 'b', 'c', 'd'],
  );
  assert.equal(out[0].group, 'dependencies');
  assert.equal(out[0].version, '^1.0.0');
  assert.equal(out[0].ecosystem, 'npm');
});

test('parsePackageJson: dedupes name across groups (first wins)', () => {
  const txt = JSON.stringify({
    dependencies: { a: '1.0.0' },
    devDependencies: { a: '2.0.0' },
  });
  const out = parsePackageJson(txt);
  assert.equal(out.length, 1);
  assert.equal(out[0].version, '1.0.0');
  assert.equal(out[0].group, 'dependencies');
});

test('parsePackageJson: throws on invalid JSON', () => {
  assert.throws(() => parsePackageJson('{bad'), SyntaxError);
});

test('parsePackageJson: throws on JSON array', () => {
  assert.throws(() => parsePackageJson('[1,2,3]'));
});

test('parsePackageJson: empty deps object yields empty list', () => {
  assert.deepEqual(parsePackageJson('{"dependencies":{}}'), []);
});

test('NPM_GROUPS covers the four standard groups', () => {
  assert.deepEqual(NPM_GROUPS, [
    'dependencies',
    'devDependencies',
    'peerDependencies',
    'optionalDependencies',
  ]);
});

test('parsePackageLock: extracts names, versions and licenses', () => {
  const txt = JSON.stringify({
    lockfileVersion: 3,
    packages: {
      '': { name: 'root' },
      'node_modules/lodash': { version: '4.17.21', license: 'MIT' },
      'node_modules/foo/node_modules/bar': { version: '1.0.0', license: 'ISC', dev: true },
    },
  });
  const out = parsePackageLock(txt);
  assert.equal(out.length, 2);
  const lodash = out.find((e) => e.name === 'lodash');
  assert.equal(lodash.version, '4.17.21');
  assert.equal(lodash.declaredLicense, 'MIT');
  assert.equal(lodash.group, 'dependencies');
  const bar = out.find((e) => e.name === 'bar');
  assert.equal(bar.name, 'bar');
  assert.equal(bar.group, 'devDependencies');
});

test('parsePackageLock: ignores the root "" entry', () => {
  const out = parsePackageLock('{"packages":{"":{"name":"root"}}}');
  assert.equal(out.length, 0);
});

test('normalizeLicenseField: string, object, and empty', () => {
  assert.equal(normalizeLicenseField('MIT'), 'MIT');
  assert.equal(normalizeLicenseField({ type: 'ISC', url: 'x' }), 'ISC');
  assert.equal(normalizeLicenseField(''), '');
  assert.equal(normalizeLicenseField(undefined), '');
  assert.equal(normalizeLicenseField({ url: 'x' }), '');
});

test('parseRequirements: basic pins and ranges', () => {
  const out = parseRequirements('flask==2.0.1\nrequests>=2.0\nnumpy');
  assert.equal(out.length, 3);
  assert.equal(out[0].name, 'flask');
  assert.equal(out[0].version, '==2.0.1');
  assert.equal(out[1].version, '>=2.0');
  assert.equal(out[2].version, '');
  assert.equal(out[0].ecosystem, 'pip');
});

test('parseRequirements: skips comments, blanks, options, includes', () => {
  const out = parseRequirements(
    ['# a comment', '', '-r other.txt', '--index-url https://x', 'flask==1.0', '   '].join('\n'),
  );
  assert.equal(out.length, 1);
  assert.equal(out[0].name, 'flask');
});

test('parseRequirements: strips inline comments', () => {
  const out = parseRequirements('django==5.0  # the web framework');
  assert.equal(out.length, 1);
  assert.equal(out[0].version, '==5.0');
});

test('parseRequirements: drops environment markers', () => {
  const out = parseRequirements('foo==1.0; python_version < "3.8"');
  assert.equal(out[0].name, 'foo');
  assert.equal(out[0].version, '==1.0');
});

test('parseRequirements: strips extras', () => {
  const out = parseRequirements('uvicorn[standard]>=0.27.0');
  assert.equal(out[0].name, 'uvicorn');
  assert.equal(out[0].version, '>=0.27.0');
});

test('parseRequirements: skips URLs and git installs', () => {
  const out = parseRequirements(
    ['git+https://github.com/x/y.git', 'https://example.com/pkg.whl', 'flask'].join('\n'),
  );
  assert.equal(out.length, 1);
  assert.equal(out[0].name, 'flask');
});

test('parseRequirements: dedupes case-insensitively', () => {
  const out = parseRequirements('Flask==1.0\nflask==2.0');
  assert.equal(out.length, 1);
  assert.equal(out[0].name, 'Flask');
});

test('parseManifest: auto dispatch to package-json', () => {
  const r = parseManifest('{"dependencies":{"react":"^18"}}');
  assert.equal(r.format, 'package-json');
  assert.equal(r.error, null);
  assert.equal(r.entries.length, 1);
});

test('parseManifest: auto dispatch to requirements', () => {
  const r = parseManifest('flask==1.0');
  assert.equal(r.format, 'requirements');
  assert.equal(r.entries[0].name, 'flask');
});

test('parseManifest: reports error, never throws, on garbage json', () => {
  const r = parseManifest('{ broken', 'package-json');
  assert.equal(r.entries.length, 0);
  assert.ok(r.error);
});

test('parseManifest: unknown format returns friendly error', () => {
  const r = parseManifest('', 'auto');
  assert.equal(r.format, 'unknown');
  assert.ok(r.error);
});

test('parseManifest: honors explicit format hint over detection', () => {
  // Looks like requirements but forced as package-json → should error out.
  const r = parseManifest('flask==1.0', 'package-json');
  assert.ok(r.error);
});
