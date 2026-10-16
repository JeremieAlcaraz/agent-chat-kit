import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, writeFile, mkdtemp, symlink, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  SDK_PACKAGES, MAX_DOCUMENT_BYTES, ConsumerContractError, parseContract, consumerDigest,
  candidateDigest, discoveryAllowed, enrollmentState, assessUpdate, observationStatus,
} from '../scripts/lib/consumer-contract.mjs';
import { main, readContractFile } from '../scripts/check-consumer-contract.mjs';

const fixtures = new URL('./fixtures/consumer-contract/', import.meta.url);
const load = async name => JSON.parse(await readFile(new URL(name, fixtures), 'utf8'));
const home = await load('mimihome.consumer.json');
const policy = await load('authority.example.json');
const clone = value => structuredClone(value);
const digest = 'a'.repeat(64), sourceCommit = 'b'.repeat(40);
const at = '2026-10-14T12:00:00Z', now = Date.parse(at);
const sri = 'sha512-' + Buffer.alloc(64, 1).toString('base64');
const proof = kind => ({ kind, reference: kind === 'lockfile' ? 'pnpm-lock.yaml' : `evidence/${kind}.json`, digest, recordedAt: at });
const packages = v => SDK_PACKAGES.filter(name => name !== '@jeremie/chat-ui' || !v.startsWith('0.3.')).map(name => ({ name, version: v, integrity: sri }));
function scenario() {
  const consumer = clone(home);
  consumer.enrollment = 'prepare'; consumer.updates.policy = 'patch';
  const authority = clone(policy);
  authority.grants = [{
    consumerId: consumer.consumerId, repository: consumer.repository.repository,
    configDigest: consumerDigest(consumer), adapterId: consumer.delivery.adapterId,
    targetId: consumer.delivery.targetId, actions: ['prepare', 'deliver'],
    endpointAllowlist: Object.values(consumer.delivery.endpoints), approval: proof('owner-approval'),
  }];
  authority.readiness = { runner: 'verified', snapshotReader: 'verified', evidence: [proof('workflow'), proof('runtime')] };
  return {
    schemaVersion: 1, kind: 'assessment', consumer, authority,
    release: { schemaVersion: 1, kind: 'release', version: '0.3.2', publishedAt: at, status: 'complete', packages: packages('0.3.2'),
      peers: clone(consumer.updates.peers), compatibility: 'verified', evidence: [proof('registry'), proof('workflow')] },
    source: { commit: sourceCommit, dirty: false, packages: packages('0.3.1'),
      lockfile: { state: 'resolved', path: 'pnpm-lock.yaml', digest }, provenance: [proof('lockfile')] },
    peerVersions: { node: '22.23.1', ai: '7.0.26', hono: '4.12.0', pi: '0.84.1' },
    checks: 'unknown', checksEvidence: null, runState: 'idle', operationState: 'new',
  };
}
function bind(s) { s.checksEvidence = { candidateDigest: candidateDigest(s), provenance: proof('workflow') }; s.checks = 'passed'; return s; }
function observation() {
  const s = scenario();
  const own = s.source.packages.filter(p => s.consumer.packages.includes(p.name));
  const manifest = { schemaVersion: 1, kind: 'build', surface: 'backend', buildId: digest, builtAt: at, sourceCommit, dirty: false,
    packages: own, provenance: [proof('build')] };
  const source = { ...s.source, packages: clone(own) };
  // Independent frontend/backend artifact fingerprints, not an assumed identical file.
  const frontend = { ...clone(manifest), surface: 'frontend', buildId: 'c'.repeat(64) };
  const published = { ...s.release, version: '0.3.1', packages: packages('0.3.1') };
  return { schemaVersion: 1, kind: 'observation', consumerId: home.consumerId, repository: clone(home.repository),
    collectedAt: at, lastSuccessAt: at, state: 'ok', source, published, frontend, backend: manifest,
    deliveryStatus: 'verified', technicalCode: 'none', evidence: [proof('runtime')] };
}
const rejects = v => assert.throws(() => parseContract(v), e => e instanceof ConsumerContractError &&
  !e.message.includes('SENSITIVE_SENTINEL'));
const check = (edit, code, prepare = false) => {
  const s = scenario(); edit(s); const result = assessUpdate(s);
  assert.equal(result.code, code); assert.equal(result.eligibleToPrepare, prepare);
  assert.equal(result.eligibleToDeliver, false); assert.equal(result.assessmentOnly, true);
};

for (const name of ['mimihome', 'mimijob', 'mimirelation', 'mimibook']) {
  test(`illustrative ${name} config is valid but does not grant an update`, async () => {
    const c = await load(`${name}.consumer.json`);
    assert.equal(parseContract(c).kind, 'consumer');
    assert.equal(enrollmentState(c, policy), 'enrolled');
    assert.equal(c.enrollment, 'observe');
    assert.equal(c.updates.policy, 'manual');
  });
}
test('UI release cohort preserves historical receipts and requires eight packages from the 0.4 minor', () => {
  const r = scenario().release;
  assert.equal(parseContract(r).packages.length, 7);
  for (const version of ['0.4.0-beta.1', '0.4.0', '0.4.1', '1.0.0']) {
    const next = { ...clone(r), version, packages: packages(version) };
    assert.equal(parseContract(next).packages.length, 8);
    rejects({ ...next, packages: next.packages.filter(p => p.name !== '@jeremie/chat-ui') });
  }
  rejects({ ...r, packages: [...r.packages, { name: '@jeremie/chat-ui', version: r.version, integrity: sri }] });
});

test('UI opt-in needs a fresh matching grant and declared compatible React peers', () => {
  const s = scenario(); s.consumer.packages.push('@jeremie/chat-ui');
  s.consumer.updates.sdkRange = '>=0.4.0 <0.5.0';
  s.consumer.updates.peers.react = '>=18.3.1 <20';
  s.source.packages = packages('0.4.0'); s.release.version = '0.4.1'; s.release.packages = packages('0.4.1');
  s.release.peers.react = '>=18.3.1 <20'; s.peerVersions.react = '18.3.1';
  assert.equal(assessUpdate(s).code, 'PREPARATION_NOT_AUTHORIZED');
  s.authority.grants[0].configDigest = consumerDigest(s.consumer);
  assert.equal(assessUpdate(s).code, 'CHECKS_REQUIRED'); assert.equal(assessUpdate(s).eligibleToDeliver, false);
  for (const version of ['17.0.2', '20.0.0']) { s.peerVersions.react = version; assert.equal(assessUpdate(s).code, 'PEER_INCOMPATIBLE'); }
  s.peerVersions.react = '19.2.7'; assert.equal(assessUpdate(s).code, 'CHECKS_REQUIRED');
  delete s.peerVersions.react; assert.equal(assessUpdate(s).code, 'PEER_INCOMPATIBLE');
  s.peerVersions.react = '18.3.1'; delete s.release.peers.react; assert.equal(assessUpdate(s).code, 'PEER_REQUIREMENTS_UNKNOWN');
  s.release.peers.react = '>=18.3.1 <20'; delete s.consumer.updates.peers.react;
  s.authority.grants[0].configDigest = consumerDigest(s.consumer);
  assert.equal(assessUpdate(s).code, 'PEER_REQUIREMENTS_UNKNOWN');
});

test('a legacy complete release cannot update an enrolled UI package that it does not contain', () => {
  const s = scenario(); s.consumer.packages.push('@jeremie/chat-ui');
  s.authority.grants[0].configDigest = consumerDigest(s.consumer);
  assert.equal(assessUpdate(s).code, 'RELEASE_PACKAGES_MISSING');
});

test('detected, enrolled and authorized are independent of schema validity', () => {
  assert.equal(enrollmentState(null, policy), 'detected');
  const s = scenario(); assert.equal(enrollmentState(s.consumer, s.authority), 'authorized');
  s.authority.grants = []; assert.equal(enrollmentState(s.consumer, s.authority), 'enrolled');
});
test('owner scope discovers a new repository without any central consumer registration', () => {
  assert.equal(discoveryAllowed({ ...home.repository, repository: 'fixture-owner/new-project' }, policy), true);
  assert.equal(discoveryAllowed({ ...home.repository, repository: 'outsider/new-project' }, policy), false);
  assert.equal(discoveryAllowed({ ...home.repository, origin: 'https://other.example.test' }, policy), false);
  const scoped = clone(policy); scoped.scope = { owners: [], repositories: [home.repository.repository] };
  assert.equal(discoveryAllowed(home.repository, scoped), true);
  assert.equal(discoveryAllowed({ ...home.repository, repository: 'fixture-owner/new-project' }, scoped), false);
});
test('canonical config digest ignores key order, not content or array order', () => {
  assert.equal(consumerDigest(home), consumerDigest(Object.fromEntries(Object.entries(home).reverse())));
  const c = clone(home); c.source.dataRoot = '/var/lib/other';
  assert.notEqual(consumerDigest(home), consumerDigest(c));
  c.packages.reverse(); assert.notEqual(consumerDigest(home), consumerDigest(c));
});
for (const [name, mutate] of [
  ['unknown field', c => { c.token = 'SENSITIVE_SENTINEL'; }],
  ['nested secret', c => { c.source.secret = 'SENSITIVE_SENTINEL'; }],
  ['self-authorization', c => { c.delivery.authorized = true; }],
  ['mapping without inventory provenance', c => { c.mapping.provenance.kind = 'owner-approval'; }],
  ['embedded env', c => { c.validation.env = { KEY: 'SENSITIVE_SENTINEL' }; }],
  ['raw shell', c => { c.validation.scripts.test = 'pnpm test; echo SENSITIVE_SENTINEL'; }],
  ['shell expansion', c => { c.validation.scripts.build = '$(whoami)'; }],
  ['newline identifier', c => { c.validation.scripts.test = 'test\n'; }],
  ['newline consumer id', c => { c.consumerId += '\n'; }],
  ['URL password', c => { c.delivery.endpoints.health = 'https://user:SENSITIVE_SENTINEL@app.example.test/health'; }],
  ['URL query', c => { c.delivery.endpoints.health += '?token=SENSITIVE_SENTINEL'; }],
  ['URL fragment', c => { c.delivery.endpoints.health += '#SENSITIVE_SENTINEL'; }],
  ['HTTP URL', c => { c.delivery.endpoints.health = 'http://app.example.test/health'; }],
  ['file URL', c => { c.delivery.endpoints.health = 'file:///etc/passwd'; }],
  ['URL backslash', c => { c.delivery.endpoints.health = 'https://app.example.test\\@outsider.test/'; }],
  ['noncanonical origin', c => { c.repository.origin += '/repo'; }],
  ['path traversal', c => { c.projectRoot = '../other'; }],
  ['absolute project root', c => { c.projectRoot = '/root'; }],
  ['backslash path', c => { c.projectRoot = 'apps\\other'; }],
  ['newline path', c => { c.source.dataRoot += '\n'; }],
  ['overlapping data', c => { c.source.dataRoot = c.source.mirrorRoot + '/data'; }],
  ['overlapping deps', c => { c.source.dependenciesRoot = '/srv'; }],
  ['multiple lockfile managers', c => { c.validation.packageManager = 'npm'; }],
  ['lockfile list', c => { c.validation.lockfile = ['pnpm-lock.yaml', 'package-lock.json']; }],
  ['duplicate package', c => { c.packages.push(c.packages[0]); }],
  ['unknown package', c => { c.packages[0] = '@outsider/chat-core'; }],
  ['bad semver range', c => { c.updates.sdkRange = 'latest'; }],
  ['unpinned package manager', c => { c.validation.packageManagerVersion = '^11.5.0'; }],
  ['unsupported schema', c => { c.schemaVersion = 2; }],
]) test(`rejects ${name} without echoing input`, () => { const c = clone(home); mutate(c); rejects(c); });

test('immutable git and npm profiles have no live runtime paths', () => {
  const c = clone(home); c.source = { kind: 'git', branch: 'maintenance/chat' };
  c.validation.packageManager = 'npm'; c.validation.lockfile = 'package-lock.json';
  assert.equal(parseContract(c).source.kind, 'git');
  c.source.dataRoot = '/var/lib/app'; rejects(c);
});
test('authority rejects unscoped grants, duplicate scope, ambiguous grants and unproved readiness', () => {
  const s = scenario(); s.authority.grants[0].repository = 'other/project'; rejects(s.authority);
  const a = clone(policy); a.scope.owners.push(a.scope.owners[0]); rejects(a);
  const b = scenario().authority; b.grants.push(clone(b.grants[0])); rejects(b);
  const c = clone(policy); c.readiness.runner = 'verified'; rejects(c);
  const d = scenario().authority; d.readiness.evidence = [proof('workflow')]; rejects(d);
});
test('Git write, PR and merge authority cannot be inferred from prepare or delivery', () => {
  const a = scenario().authority, g = a.grants[0];
  assert.deepEqual(g.actions, ['prepare', 'deliver']);
  g.actions.push('merge'); rejects(a);
  g.actions.push('open-pr'); rejects(a);
  g.gitBranchPrefix = 'sdk-updates/'; assert.equal(parseContract(a).kind, 'authority');
});
test('compatible patch can be prepared before local checks, but not delivered', () => check(() => {}, 'CHECKS_REQUIRED', true));
test('passing checks bound to candidate, idle runtime and explicit authority only assess eligibility', () => {
  const r = assessUpdate(bind(scenario()));
  assert.equal(r.eligibleToPrepare, true); assert.equal(r.eligibleToDeliver, true); assert.equal(r.assessmentOnly, true);
});
for (const [name, edit, code, prepare = false] of [
  ['foreign forge', s => { s.consumer.repository.origin = 'https://other.example.test'; }, 'REPOSITORY_NOT_ALLOWED'],
  ['foreign owner', s => { s.consumer.repository.repository = 'other/project'; }, 'REPOSITORY_NOT_ALLOWED'],
  ['observe-only', s => { s.consumer.enrollment = 'observe'; }, 'OBSERVE_ONLY'],
  ['no authority', s => { s.authority.grants = []; }, 'PREPARATION_NOT_AUTHORIZED'],
  ['changed target', s => { s.consumer.delivery.targetId = 'other'; }, 'PREPARATION_NOT_AUTHORIZED'],
  ['changed URL', s => { s.consumer.delivery.endpoints.health = 'https://other.example.test/health'; }, 'PREPARATION_NOT_AUTHORIZED'],
  ['URL not in allowlist', s => { s.authority.grants[0].endpointAllowlist.pop(); }, 'PREPARATION_NOT_AUTHORIZED'],
  ['changed config', s => { s.consumer.validation.scripts.test = 'other-test'; }, 'PREPARATION_NOT_AUTHORIZED'],
  ['manual updates', s => { s.consumer.updates.policy = 'manual'; s.authority.grants[0].configDigest = consumerDigest(s.consumer); }, 'MANUAL_POLICY'],
  ['dirty source', s => { s.source.dirty = true; }, 'SOURCE_NOT_PINNED'],
  ['unknown source', s => { s.source.commit = null; }, 'SOURCE_NOT_PINNED'],
  ['ambiguous lockfile', s => { s.source.lockfile.state = 'ambiguous'; }, 'LOCKFILE_NOT_RESOLVED'],
  ['unresolved lockfile', s => { s.source.lockfile.state = 'unknown'; }, 'LOCKFILE_NOT_RESOLVED'],
  ['wrong lockfile', s => { s.source.lockfile.path = 'nested/pnpm-lock.yaml'; s.source.provenance[0].reference = s.source.lockfile.path; }, 'LOCKFILE_NOT_EXPECTED'],
  ['partial release', s => { s.release.status = 'incomplete'; s.release.packages.pop(); }, 'RELEASE_INCOMPLETE'],
  ['unverified compatibility', s => { s.release.compatibility = 'unknown'; }, 'COMPATIBILITY_NOT_VERIFIED'],
  ['incompatible release', s => { s.release.compatibility = 'incompatible'; }, 'COMPATIBILITY_NOT_VERIFIED'],
  ['unresolved package', s => { s.source.packages[0].integrity = null; }, 'SOURCE_PACKAGES_UNRESOLVED'],
  ['missing consumed package', s => { s.source.packages.shift(); }, 'SOURCE_PACKAGES_UNRESOLVED'],
  ['package group drift', s => { s.source.packages[0].version = '0.3.0'; }, 'SOURCE_GROUP_DRIFT'],
  ['custom archives', s => { s.source.packages.forEach(p => { p.version = '0.3.1-screen35'; }); }, 'CUSTOM_OR_PRERELEASE'],
  ['custom build metadata', s => { s.source.packages.forEach(p => { p.version = '0.3.1+custom'; }); }, 'CUSTOM_OR_PRERELEASE'],
  ['same version', s => { s.release.version = '0.3.1'; s.release.packages = packages('0.3.1'); }, 'ALREADY_CURRENT'],
  ['downgrade', s => { s.release.version = '0.3.0'; s.release.packages = packages('0.3.0'); }, 'DOWNGRADE_REFUSED'],
  ['pre-1 minor', s => { s.release.version = '0.4.0'; s.release.packages = packages('0.4.0'); }, 'EXPLICIT_RELEASE_REVIEW_REQUIRED'],
  ['major', s => { s.release.version = '1.0.0'; s.release.packages = packages('1.0.0'); }, 'EXPLICIT_RELEASE_REVIEW_REQUIRED'],
  ['SDK constraint', s => { s.consumer.updates.sdkRange = '0.3.1'; s.authority.grants[0].configDigest = consumerDigest(s.consumer); }, 'SDK_RANGE_INCOMPATIBLE'],
  ['Node too old', s => { s.peerVersions.node = '22.23.0'; }, 'PEER_INCOMPATIBLE'],
  ['AI SDK next major', s => { s.peerVersions.ai = '8.0.0'; }, 'PEER_INCOMPATIBLE'],
  ['Pi wrong minor', s => { s.peerVersions.pi = '0.85.0'; }, 'PEER_INCOMPATIBLE'],
  ['Hono next major', s => { s.peerVersions.hono = '5.0.0'; }, 'PEER_INCOMPATIBLE'],
  ['missing Pi', s => { delete s.peerVersions.pi; }, 'PEER_INCOMPATIBLE'],
  ['release peers missing', s => { delete s.release.peers.pi; }, 'PEER_REQUIREMENTS_UNKNOWN'],
  ['release narrows peers', s => { s.release.peers.ai = '>=7.0.31 <8'; }, 'PEER_INCOMPATIBLE'],
  ['runner unverified', s => { s.authority.readiness.runner = 'unknown'; }, 'RUNNER_NOT_VERIFIED'],
  ['failed checks', s => { s.checks = 'failed'; }, 'CHECKS_FAILED'],
  ['old checks', s => { bind(s); s.checksEvidence.candidateDigest = 'd'.repeat(64); }, 'CHECKS_NOT_BOUND', true],
  ['prepare only', s => { s.authority.grants[0].actions = ['prepare']; bind(s); }, 'DELIVERY_NOT_AUTHORIZED', true],
  ['reader unverified', s => { s.authority.readiness.snapshotReader = 'unknown'; bind(s); }, 'SNAPSHOT_READER_NOT_VERIFIED', true],
  ['active chat', s => { s.runState = 'active'; bind(s); }, 'WAIT_FOR_SAFE_HANDOVER', true],
  ['unknown runs', s => { s.runState = 'unknown'; bind(s); }, 'WAIT_FOR_SAFE_HANDOVER', true],
  ['uncertain operation', s => { s.operationState = 'uncertain'; }, 'STATUS_ONLY'],
]) test(`blocks ${name}`, () => check(edit, code, prepare));

test('complete release requires every fixed-group package, exact versions, registry proof and valid SRI', () => {
  const r = scenario().release; r.packages.pop(); rejects(r);
  const a = scenario().release; a.packages[0].version = '0.3.3'; rejects(a);
  const b = scenario().release; b.packages[0].integrity = 'sha512-bad'; rejects(b);
  const c = scenario().release; c.evidence = [proof('workflow')]; rejects(c);
  const d = scenario().release; d.evidence = [proof('registry')]; rejects(d);
});
test('contract package allowlist agrees with the approved fixed release group', async () => {
  const changesets = JSON.parse(await readFile(new URL('../.changeset/config.json', import.meta.url), 'utf8'));
  assert.deepEqual(SDK_PACKAGES.toSorted(), changesets.fixed[0].toSorted());
});
test('validators and judgments are pure, offline and do not alter caller documents', async () => {
  const s = scenario(), original = JSON.stringify(s), fetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('Network must not be used'); };
  try { parseContract(s); consumerDigest(s.consumer); candidateDigest(s); assessUpdate(s); }
  finally { globalThis.fetch = fetch; }
  assert.equal(JSON.stringify(s), original);
  const text = await readFile(new URL('../scripts/lib/consumer-contract.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(text, /from ['"]node:(?:fs|child_process|http|https|net)|process\.env|\bfetch\s*\(/);
});

test('fresh matching SDK groups with independent build IDs are current, not live health', () => {
  assert.equal(observationStatus(observation(), { now }), 'current');
});
for (const [name, edit, status] of [
  ['old collection', () => {}, 'stale'],
  ['missing success', o => { o.state = 'unavailable'; o.technicalCode = 'unreachable'; o.lastSuccessAt = null; }, 'unknown'],
  ['partial refresh retains last known build', o => { o.state = 'incomplete'; o.technicalCode = 'partial-read'; }, 'stale'],
  ['runtime missing', o => { o.backend = null; }, 'unknown'],
  ['dirty mirror', o => { o.source.dirty = true; }, 'drift'],
  ['dirty frontend', o => { o.frontend.dirty = true; }, 'drift'],
  ['unknown commit', o => { o.source.commit = null; }, 'unknown'],
  ['unknown frontend commit', o => { o.frontend.sourceCommit = null; }, 'unknown'],
  ['future build timestamp', o => { o.frontend.builtAt = '2026-10-14T12:00:01Z'; }, 'unknown'],
  ['future publication timestamp', o => { o.published.publishedAt = '2026-10-14T12:00:01Z'; }, 'unknown'],
  ['different frontend commit', o => { o.frontend.sourceCommit = 'e'.repeat(40); }, 'drift'],
  ['server version differs', o => { o.backend.packages[0].version = '0.3.0'; }, 'drift'],
  ['missing resolved integrity', o => { o.frontend.packages[0].integrity = null; }, 'unknown'],
  ['different package surfaces', o => { o.frontend.packages = o.frontend.packages.filter(p => p.name === '@jeremie/chat-client');
    o.backend.packages = o.backend.packages.filter(p => p.name !== '@jeremie/chat-client'); }, 'current'],
  ['frontend containing no SDK package', o => { o.frontend.packages = []; }, 'current'],
  ['incomplete surface coverage', o => { o.frontend.packages.shift(); o.backend.packages.shift(); }, 'unknown'],
  ['runtime package absent from source', o => { o.frontend.packages.push({ name: '@jeremie/chat-ai-sdk', version: '0.3.1', integrity: sri }); }, 'drift'],
  ['manifest without lock evidence', o => { o.source.lockfile.state = 'unknown'; o.source.provenance = [proof('manifest')]; }, 'unknown'],
  ['no build evidence', o => { o.frontend.provenance = [proof('manifest')]; }, 'unknown'],
  ['no runtime evidence', o => { o.evidence = [proof('workflow')]; }, 'unknown'],
  ['old runtime proof', o => { o.evidence[0].recordedAt = '2026-10-14T11:00:00Z'; }, 'stale'],
  ['old registry proof', o => { o.published.evidence[0].recordedAt = '2026-10-14T11:00:00Z'; }, 'stale'],
  ['future proof', o => { o.evidence[0].recordedAt = '2026-10-14T12:00:01Z'; }, 'unknown'],
  ['no published evidence', o => { o.published = null; }, 'unknown'],
  ['release ahead of runtime', o => { o.published.version = '0.3.2'; o.published.packages = packages('0.3.2'); }, 'behind'],
  ['runtime ahead of release', o => { o.published.version = '0.3.0'; o.published.packages = packages('0.3.0'); }, 'drift'],
  ['same version different archive', o => { o.published.packages[0].integrity = 'sha512-' + Buffer.alloc(64, 2).toString('base64'); }, 'drift'],
]) test(`observation: ${name}`, () => {
  const o = observation(); edit(o);
  assert.equal(observationStatus(o, { now: name === 'old collection' ? now + 901000 : now }), status);
});
test('timestamp, success ordering, snapshot ordering and duplicate identity guards', () => {
  const o = observation(); o.collectedAt = '2026-02-30T12:00:00Z'; rejects(o);
  const a = observation(); a.lastSuccessAt = '2026-10-14T12:00:01Z'; rejects(a);
  const s = { schemaVersion: 1, kind: 'snapshot', generatedAt: at, observations: [observation()] };
  assert.equal(parseContract(s).kind, 'snapshot');
  s.observations.push(clone(s.observations[0])); rejects(s);
  s.observations.pop(); s.generatedAt = '2026-10-14T11:00:00Z'; rejects(s);
  assert.equal(observationStatus(observation(), { now: now - 1 }), 'unknown');
  assert.throws(() => observationStatus(observation(), { now: NaN }), ConsumerContractError);
});
test('missing or malformed documents fail closed with static codes only', () => {
  for (const value of [null, {}, { kind: '__proto__' }, { kind: 'SENSITIVE_SENTINEL' }, { kind: 'snapshot', schemaVersion: 9 }]) rejects(value);
  const cycle = { kind: 'consumer' }; cycle.self = cycle; rejects(cycle);
  rejects({ kind: 'consumer', text: 'SENSITIVE_SENTINEL'.repeat(MAX_DOCUMENT_BYTES / 10) });
});
test('CLI validates examples and a caller-supplied file, with no input echo or activation', async () => {
  const output = []; assert.equal(await main([], { output: v => output.push(v) }), 0);
  assert.deepEqual(JSON.parse(output[0]), { valid: true, examples: 6, mode: 'offline-validation', activation: false });
  assert.equal(await main(['--file', fileURLToPath(new URL('mimihome.consumer.json', fixtures))], { output: v => output.push(v) }), 0);
  assert.equal(await main(['--token', 'SENSITIVE_SENTINEL'], { output: v => output.push(v) }), 1);
  assert.equal(await main(['--file', '/not-found/SENSITIVE_SENTINEL'], { output: v => output.push(v) }), 1);
  assert.doesNotMatch(output.join(''), /SENSITIVE_SENTINEL/);
});
test('CLI never writes files and rejects secrets, oversized/nonregular files and symlinks', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'consumer-contract-'));
  try {
    const config = join(dir, 'config.json'); await writeFile(config, JSON.stringify(home));
    const before = await readFile(config, 'utf8'), files = await readdir(dir);
    assert.equal((await readContractFile(config)).kind, 'consumer');
    assert.equal(await readFile(config, 'utf8'), before); assert.deepEqual(await readdir(dir), files);
    const link = join(dir, 'link.json'); await symlink(config, link);
    await assert.rejects(readContractFile(link), ConsumerContractError);
    await assert.rejects(readContractFile(dir), ConsumerContractError);
    const fifo = join(dir, 'fifo'); execFileSync('mkfifo', [fifo]);
    await assert.rejects(readContractFile(fifo), ConsumerContractError);
    await writeFile(config, 'SENSITIVE_SENTINEL');
    const out = []; assert.equal(await main(['--file', config], { output: v => out.push(v) }), 1);
    assert.doesNotMatch(out.join(''), /SENSITIVE_SENTINEL/);
    await writeFile(config, JSON.stringify({ ...home, token: 'SENSITIVE_SENTINEL' }));
    assert.equal(await main(['--file', config], { output: v => out.push(v) }), 1);
    assert.doesNotMatch(out.join(''), /SENSITIVE_SENTINEL/);
    await writeFile(config, ' '.repeat(MAX_DOCUMENT_BYTES + 1));
    await assert.rejects(readContractFile(config), ConsumerContractError);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
