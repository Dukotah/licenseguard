import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractNpmLicense,
  extractPypiLicense,
  licenseFromClassifiers,
  resolveOne,
  resolveTree,
  DEFAULT_TREE_OPTS,
} from '../src/resolve.js';

// ── A tiny fake fetch: given a URL→doc map, returns Response-like objects ─────
function fakeFetch(routes) {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    for (const [needle, doc] of Object.entries(routes)) {
      if (url.includes(needle)) {
        if (doc === 404) return { ok: false, status: 404, json: async () => ({}) };
        return { ok: true, status: 200, json: async () => doc };
      }
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  fn.calls = calls;
  return fn;
}

// ── extractNpmLicense ────────────────────────────────────────────────────────
test('extractNpmLicense: modern string field', () => {
  assert.equal(extractNpmLicense({ license: 'MIT' }), 'MIT');
});

test('extractNpmLicense: license object form', () => {
  assert.equal(extractNpmLicense({ license: { type: 'Apache-2.0', url: 'x' } }), 'Apache-2.0');
});

test('extractNpmLicense: legacy licenses array (single)', () => {
  assert.equal(extractNpmLicense({ licenses: [{ type: 'BSD-3-Clause' }] }), 'BSD-3-Clause');
});

test('extractNpmLicense: legacy licenses array (multiple → OR)', () => {
  assert.equal(
    extractNpmLicense({ licenses: [{ type: 'MIT' }, { type: 'Apache-2.0' }] }),
    '(MIT OR Apache-2.0)',
  );
});

test('extractNpmLicense: missing → empty', () => {
  assert.equal(extractNpmLicense({}), '');
  assert.equal(extractNpmLicense(null), '');
});

// ── extractPypiLicense / classifiers ─────────────────────────────────────────
test('extractPypiLicense: short explicit license wins', () => {
  assert.equal(extractPypiLicense({ info: { license: 'MIT' } }), 'MIT');
});

test('extractPypiLicense: long/multiline license falls back to classifiers', () => {
  const doc = {
    info: {
      license: 'MIT License\n\nCopyright (c) ...\nPermission is hereby granted, free of charge...',
      classifiers: ['License :: OSI Approved :: MIT License'],
    },
  };
  assert.equal(extractPypiLicense(doc), 'MIT');
});

test('licenseFromClassifiers: maps AGPL classifier', () => {
  assert.equal(
    licenseFromClassifiers(['License :: OSI Approved :: GNU Affero General Public License v3']),
    'AGPL-3.0-only',
  );
});

test('licenseFromClassifiers: ignores non-license classifiers', () => {
  assert.equal(licenseFromClassifiers(['Programming Language :: Python :: 3']), '');
});

// ── resolveOne ───────────────────────────────────────────────────────────────
test('resolveOne: npm package resolves live and classifies', async () => {
  const fetch = fakeFetch({ 'registry.npmjs.org/left-pad/latest': { license: 'WTFPL' } });
  const r = await resolveOne(
    { name: 'left-pad', version: '1.0.0', group: 'dependencies', ecosystem: 'npm' },
    { fetch },
  );
  assert.equal(r.resolvedFrom, 'npm-live');
  assert.equal(r.tier, 'public-domain');
  assert.equal(r.license, 'WTFPL');
});

test('resolveOne: AGPL npm package flagged network-copyleft', async () => {
  const fetch = fakeFetch({ '/some-agpl/latest': { license: 'AGPL-3.0-only' } });
  const r = await resolveOne({ name: 'some-agpl', ecosystem: 'npm' }, { fetch });
  assert.equal(r.tier, 'network-copyleft');
});

test('resolveOne: pip package hits the PyPI URL', async () => {
  const fetch = fakeFetch({ 'pypi.org/pypi/somelib/json': { info: { license: 'BSD-3-Clause' } } });
  const r = await resolveOne({ name: 'somelib', ecosystem: 'pip' }, { fetch });
  assert.equal(r.resolvedFrom, 'pypi-live');
  assert.equal(r.tier, 'permissive');
  assert.ok(fetch.calls.some((u) => u.includes('pypi.org/pypi/somelib/json')));
});

test('resolveOne: scoped npm name is URL-encoded correctly', async () => {
  const fetch = fakeFetch({ '@scope/pkg/latest': { license: 'MIT' } });
  await resolveOne({ name: '@scope/pkg', ecosystem: 'npm' }, { fetch });
  const url = fetch.calls[0];
  assert.ok(url.includes('@scope/'), 'scope slash preserved: ' + url);
  assert.ok(url.endsWith('/latest'));
});

test('resolveOne: registry error → live-error, never throws', async () => {
  const fetch = fakeFetch({ '/gone/latest': 404 });
  const r = await resolveOne({ name: 'gone', ecosystem: 'npm' }, { fetch });
  assert.equal(r.resolvedFrom, 'live-error');
  assert.ok(r.error);
});

test('resolveOne: requires a fetch implementation', async () => {
  await assert.rejects(() => resolveOne({ name: 'x', ecosystem: 'npm' }, {}));
});

test('resolveOne: empty license stays unresolved', async () => {
  const fetch = fakeFetch({ '/nolic/latest': { version: '1.0.0' } });
  const r = await resolveOne({ name: 'nolic', ecosystem: 'npm' }, { fetch });
  assert.equal(r.resolvedFrom, 'unresolved');
});

// ── resolveTree (transitive walk) ────────────────────────────────────────────
test('resolveTree: walks transitive deps and tags direct vs transitive', async () => {
  const fetch = fakeFetch({
    'registry.npmjs.org/app-root/latest': {
      version: '1.0.0',
      license: 'MIT',
      dependencies: { 'hidden-gpl': '^1.0.0' },
    },
    'registry.npmjs.org/hidden-gpl/latest': { version: '2.0.0', license: 'GPL-3.0-only' },
  });
  const { results } = await resolveTree(
    [{ name: 'app-root', version: '^1.0.0', group: 'dependencies', ecosystem: 'npm' }],
    { fetch },
  );
  const root = results.find((r) => r.name === 'app-root');
  const trans = results.find((r) => r.name === 'hidden-gpl');
  assert.equal(root.direct, true);
  assert.equal(root.depth, 0);
  assert.equal(trans.direct, false);
  assert.equal(trans.depth, 1);
  assert.equal(trans.tier, 'strong-copyleft', 'transitive GPL is caught');
});

test('resolveTree: dedupes shared transitive dependencies', async () => {
  const fetch = fakeFetch({
    '/a/latest': { license: 'MIT', dependencies: { shared: '1' } },
    '/b/latest': { license: 'MIT', dependencies: { shared: '1' } },
    '/shared/latest': { license: 'ISC' },
  });
  const { results } = await resolveTree(
    [
      { name: 'a', group: 'dependencies', ecosystem: 'npm' },
      { name: 'b', group: 'dependencies', ecosystem: 'npm' },
    ],
    { fetch },
  );
  const shared = results.filter((r) => r.name === 'shared');
  assert.equal(shared.length, 1, 'shared dep resolved once');
});

test('resolveTree: excludes devDependencies by default, includes with flag', async () => {
  const routes = {
    '/prod/latest': { license: 'MIT' },
    '/devonly/latest': { license: 'MIT' },
  };
  const entries = [
    { name: 'prod', group: 'dependencies', ecosystem: 'npm' },
    { name: 'devonly', group: 'devDependencies', ecosystem: 'npm' },
  ];
  const noDev = await resolveTree(entries, { fetch: fakeFetch(routes) });
  assert.ok(!noDev.results.some((r) => r.name === 'devonly'));
  const withDev = await resolveTree(entries, { fetch: fakeFetch(routes), includeDev: true });
  assert.ok(withDev.results.some((r) => r.name === 'devonly'));
});

test('resolveTree: respects maxDepth (does not descend past cap)', async () => {
  const fetch = fakeFetch({
    '/d0/latest': { license: 'MIT', dependencies: { d1: '1' } },
    '/d1/latest': { license: 'MIT', dependencies: { d2: '1' } },
    '/d2/latest': { license: 'GPL-3.0-only' },
  });
  const { results } = await resolveTree(
    [{ name: 'd0', group: 'dependencies', ecosystem: 'npm' }],
    { fetch, maxDepth: 1 },
  );
  assert.ok(results.some((r) => r.name === 'd1'));
  assert.ok(!results.some((r) => r.name === 'd2'), 'depth cap stops the walk');
});

test('resolveTree: respects maxPackages and reports truncation', async () => {
  const fetch = fakeFetch({
    '/root/latest': { license: 'MIT', dependencies: { one: '1', two: '1', three: '1' } },
    '/one/latest': { license: 'MIT' },
    '/two/latest': { license: 'MIT' },
    '/three/latest': { license: 'MIT' },
  });
  const out = await resolveTree(
    [{ name: 'root', group: 'dependencies', ecosystem: 'npm' }],
    { fetch, maxPackages: 2 },
  );
  assert.ok(out.results.length <= 2);
  assert.equal(out.truncated, true);
});

test('resolveTree: onProgress is called per resolved package', async () => {
  const fetch = fakeFetch({ '/x/latest': { license: 'MIT' } });
  const seen = [];
  await resolveTree([{ name: 'x', group: 'dependencies', ecosystem: 'npm' }], {
    fetch,
    onProgress: (p) => seen.push(p),
  });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].name, 'x');
});

test('resolveTree: a failed fetch becomes a live-error result, walk continues', async () => {
  const fetch = fakeFetch({
    '/ok/latest': { license: 'MIT' },
    '/broken/latest': 404,
  });
  const { results } = await resolveTree(
    [
      { name: 'ok', group: 'dependencies', ecosystem: 'npm' },
      { name: 'broken', group: 'dependencies', ecosystem: 'npm' },
    ],
    { fetch },
  );
  assert.equal(results.length, 2);
  const broken = results.find((r) => r.name === 'broken');
  assert.equal(broken.resolvedFrom, 'live-error');
});

test('DEFAULT_TREE_OPTS: sane caps', () => {
  assert.ok(DEFAULT_TREE_OPTS.maxDepth >= 1);
  assert.ok(DEFAULT_TREE_OPTS.maxPackages >= 50);
});

test('resolveTree: a direct dep that also appears transitively stays tagged direct', async () => {
  // lodash is a direct dep AND a transitive dep of "util-lib". It must be
  // resolved once and reported as direct (depth 0), never mislabeled transitive.
  const fetch = fakeFetch({
    '/util-lib/latest': { license: 'MIT', dependencies: { lodash: '^4' } },
    '/lodash/latest': { license: 'MIT' },
  });
  const { results } = await resolveTree(
    [
      { name: 'util-lib', group: 'dependencies', ecosystem: 'npm' },
      { name: 'lodash', group: 'dependencies', ecosystem: 'npm' },
    ],
    { fetch },
  );
  const lodash = results.filter((r) => r.name === 'lodash');
  assert.equal(lodash.length, 1, 'lodash resolved exactly once');
  assert.equal(lodash[0].direct, true, 'direct declaration wins over transitive discovery');
  assert.equal(lodash[0].depth, 0);
});
