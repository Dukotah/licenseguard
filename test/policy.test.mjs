import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  makePolicy,
  applyPolicy,
  resolveLicense,
  classifyAll,
  summarize,
} from '../src/classify.js';

function resolved(name, license, ecosystem = 'npm') {
  return resolveLicense({ name, declaredLicense: license, ecosystem, group: 'dependencies' });
}

test('makePolicy: normalizes to lowercase sets', () => {
  const p = makePolicy({ allow: ['MIT', 'network-copyleft'], deny: ['GPL-3.0-only'] });
  assert.ok(p.allow.has('mit'));
  assert.ok(p.allow.has('network-copyleft'));
  assert.ok(p.deny.has('gpl-3.0-only'));
});

test('applyPolicy: deny by tier flips a permissive license to denied', () => {
  const r = applyPolicy(resolved('lib', 'GPL-3.0-only'), makePolicy({ deny: ['strong-copyleft'] }));
  assert.equal(r.policy, 'denied');
});

test('applyPolicy: allow by tier marks an AGPL dep allowed (self-host case)', () => {
  const r = applyPolicy(resolved('lib', 'AGPL-3.0-only'), makePolicy({ allow: ['network-copyleft'] }));
  assert.equal(r.policy, 'allowed');
});

test('applyPolicy: deny wins over allow', () => {
  const p = makePolicy({ allow: ['strong-copyleft'], deny: ['GPL-3.0-only'] });
  const r = applyPolicy(resolved('lib', 'GPL-3.0-only'), p);
  assert.equal(r.policy, 'denied');
});

test('applyPolicy: match by exact license id', () => {
  const r = applyPolicy(resolved('lib', 'MIT'), makePolicy({ deny: ['MIT'] }));
  assert.equal(r.policy, 'denied');
});

test('applyPolicy: no policy → default', () => {
  assert.equal(applyPolicy(resolved('lib', 'MIT'), null).policy, 'default');
  assert.equal(applyPolicy(resolved('lib', 'MIT'), makePolicy()).policy, 'default');
});

test('summarize: allowed AGPL yields clear verdict, not blocked', () => {
  const policy = makePolicy({ allow: ['network-copyleft'] });
  const results = classifyAll(
    [{ name: 'a', declaredLicense: 'AGPL-3.0-only', ecosystem: 'npm', group: 'dependencies' }],
    policy,
  );
  const s = summarize(results);
  assert.equal(s.verdict, 'clear');
  assert.equal(s.policy.allowed, 1);
});

test('summarize: denied MIT yields blocked verdict (company bans MIT? absurd but honored)', () => {
  const policy = makePolicy({ deny: ['MIT'] });
  const results = classifyAll(
    [{ name: 'a', declaredLicense: 'MIT', ecosystem: 'npm', group: 'dependencies' }],
    policy,
  );
  const s = summarize(results);
  assert.equal(s.verdict, 'blocked');
  assert.equal(s.policy.denied, 1);
});

test('summarize: without policy, verdict logic is unchanged', () => {
  const results = classifyAll([
    { name: 'a', declaredLicense: 'MIT', ecosystem: 'npm', group: 'dependencies' },
    { name: 'b', declaredLicense: 'AGPL-3.0-only', ecosystem: 'npm', group: 'dependencies' },
  ]);
  const s = summarize(results);
  assert.equal(s.verdict, 'blocked');
  assert.equal(s.policy, undefined);
});

test('classifyAll: without policy leaves results unannotated', () => {
  const results = classifyAll([
    { name: 'a', declaredLicense: 'MIT', ecosystem: 'npm', group: 'dependencies' },
  ]);
  assert.equal(results[0].policy, undefined);
});
