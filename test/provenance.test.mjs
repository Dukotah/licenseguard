import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DATA_AS_OF,
  LICENSE_COUNT,
  TIER_DETAIL,
  RELICENSE_WATCHLIST,
  isWatchlisted,
  LICENSES,
} from '../data/licenses.js';
import { resolveLicense } from '../src/classify.js';

test('DATA_AS_OF is an ISO date string', () => {
  assert.match(DATA_AS_OF, /^\d{4}-\d{2}-\d{2}$/);
});

test('LICENSE_COUNT reflects the real bundled size (not an inflated claim)', () => {
  assert.equal(LICENSE_COUNT, Object.keys(LICENSES).length);
  assert.ok(LICENSE_COUNT > 0);
});

test('isWatchlisted: known volatile packages, case-insensitive', () => {
  assert.equal(isWatchlisted('mapbox-gl'), true);
  assert.equal(isWatchlisted('MapBox-GL'), true);
  assert.equal(isWatchlisted('redis'), true);
  assert.equal(isWatchlisted('react'), false);
  assert.equal(isWatchlisted(''), false);
  assert.equal(isWatchlisted(null), false);
});

test('resolveLicense: cache hit on a watchlisted package sets staleRisk', () => {
  // mapbox-gl is in the npm cache and on the watchlist
  const r = resolveLicense({ name: 'mapbox-gl', ecosystem: 'npm', group: 'dependencies' });
  assert.equal(r.resolvedFrom, 'npm-cache');
  assert.equal(r.staleRisk, true);
});

test('resolveLicense: non-watchlisted cache hit has no staleRisk', () => {
  const r = resolveLicense({ name: 'react', ecosystem: 'npm', group: 'dependencies' });
  assert.equal(r.staleRisk, false);
});

test('resolveLicense: declared license (lockfile) does not trigger staleRisk', () => {
  const r = resolveLicense({
    name: 'redis',
    declaredLicense: 'MIT',
    ecosystem: 'npm',
    group: 'dependencies',
  });
  assert.equal(r.staleRisk, false); // declared, not cache
});

test('resolveLicense: attaches TIER_DETAIL for the resolved tier', () => {
  const r = resolveLicense({ name: 'react', ecosystem: 'npm', group: 'dependencies' });
  assert.ok(r.detail);
  assert.ok(Array.isArray(r.detail.permissions));
  assert.ok(r.detail.permissions.includes('Commercial use'));
});

test('TIER_DETAIL: every tier has structured detail', () => {
  for (const tier of ['permissive', 'weak-copyleft', 'strong-copyleft', 'network-copyleft', 'proprietary', 'public-domain', 'unknown', 'unlicensed']) {
    const d = TIER_DETAIL[tier];
    assert.ok(d, 'detail for ' + tier);
    assert.ok(Array.isArray(d.permissions));
    assert.ok(Array.isArray(d.conditions));
    assert.ok(Array.isArray(d.limitations));
    assert.equal(typeof d.discloseSource, 'string');
  }
});

test('TIER_DETAIL: network-copyleft discloses over a network', () => {
  assert.match(TIER_DETAIL['network-copyleft'].discloseSource, /network|SaaS/i);
});

test('RELICENSE_WATCHLIST is a non-empty Set', () => {
  assert.ok(RELICENSE_WATCHLIST instanceof Set);
  assert.ok(RELICENSE_WATCHLIST.size > 0);
});
