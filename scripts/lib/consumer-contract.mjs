import { createHash } from 'node:crypto';
import { z } from 'zod';
import semver from 'semver';

// Internal, offline contract. No transport, process execution or runtime activation.
export const SDK_PACKAGES = Object.freeze([
  '@jeremie/chat-core', '@jeremie/chat-actions', '@jeremie/chat-pi',
  '@jeremie/chat-ai-sdk', '@jeremie/chat-http', '@jeremie/chat-hono', '@jeremie/chat-client', '@jeremie/chat-ui',
]);
export const MAX_DOCUMENT_BYTES = 1024 * 1024;
const id = z.string().max(80).regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$(?![\s\S])/);
const repository = z.string().max(160).regex(/^[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w.-]*$(?![\s\S])/)
  .refine(v => !v.split('/').some(p => p === '.' || p === '..'));
const sha = z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
const commit = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$(?![\s\S])/);
const version = z.string().max(128).refine(v => semver.valid(v) !== null && !/^[v=\s]/.test(v) && v.trim() === v);
const range = z.string().min(1).max(256).refine(v => !/[\r\n]/.test(v) && semver.validRange(v) !== null);
const file = z.string().max(240).refine(v => v === '.' || (
  v.length > 0 && /^[\w./-]+$(?![\s\S])/.test(v) && !v.startsWith('/') && !v.endsWith('/') &&
  v.split('/').every(p => p !== '.' && p !== '..' && p.length > 0)
));
const absolutePath = z.string().max(240).refine(v => /^\/(?:[\w.-]+\/)*[\w.-]+$(?![\s\S])/.test(v) &&
  v.split('/').slice(1).every(p => p !== '.' && p !== '..'));
const scriptName = z.string().max(80).regex(/^[A-Za-z0-9][A-Za-z0-9:_-]*$(?![\s\S])/);
const timestamp = z.iso.datetime({ offset: true }).max(40).refine(v =>
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(v) &&
  Number.isFinite(Date.parse(v)));
function safeUrl(value, originOnly = false) {
  try {
    const u = new URL(value);
    return !/[\s\\]/.test(value) && !u.username && !u.password && !u.search && !u.hash &&
      u.protocol === 'https:' && (!originOnly || value === u.origin);
  } catch { return false; }
}
const url = z.string().max(400).refine(v => safeUrl(v));
const origin = z.string().max(200).refine(v => safeUrl(v, true));
const identity = z.strictObject({ origin, repository });
const integrity = z.string().max(100).refine(v => {
  const m = /^(sha256|sha512)-([A-Za-z0-9+/]+={0,2})$(?![\s\S])/.exec(v);
  if (!m) return false;
  const bytes = Buffer.from(m[2], 'base64');
  return bytes.length === (m[1] === 'sha256' ? 32 : 64) && bytes.toString('base64') === m[2];
});
const evidence = z.strictObject({
  kind: z.enum(['manifest', 'lockfile', 'registry', 'build', 'runtime', 'workflow', 'inventory', 'owner-approval']),
  reference: z.union([url, file]),
  digest: sha, recordedAt: timestamp,
});
const peerRanges = z.strictObject({ node: range, ai: range.optional(), hono: range.optional(), pi: range.optional(), react: range.optional() });
const peerVersions = z.strictObject({ node: version, ai: version.optional(), hono: version.optional(), pi: version.optional(), react: version.optional() });
const sourceConfig = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('git'), branch: z.string().max(80).regex(/^[A-Za-z0-9][A-Za-z0-9/_-]*$(?![\s\S])/)
    .refine(v => !v.includes('//') && !v.endsWith('/')) }),
  z.strictObject({
    kind: z.literal('live-one-way'), canonicalCheckout: absolutePath,
    mirrorRoot: absolutePath, dependenciesRoot: absolutePath, dataRoot: absolutePath,
  }).refine(v => {
    const paths = [v.mirrorRoot, v.dependenciesRoot, v.dataRoot];
    return new Set([v.canonicalCheckout, ...paths]).size === 4 &&
      paths.every((p, i) => paths.every((q, j) => i === j || (!p.startsWith(q + '/') && !q.startsWith(p + '/'))));
  }),
]);
const target = z.strictObject({
  adapterId: id, targetId: id,
  endpoints: z.strictObject({ health: url, frontendVersion: url, serverVersion: url }),
  drainTimeoutSeconds: z.number().int().min(1).max(3600),
});
const mapping = z.strictObject({ serviceId: id, hostId: id, provenance: evidence })
  .refine(v => v.provenance.kind === 'inventory');
const consumer = z.strictObject({
  schemaVersion: z.literal(1), kind: z.literal('consumer'), consumerId: id, repository: identity,
  projectRoot: file, packages: z.array(z.enum(SDK_PACKAGES)).min(1).max(SDK_PACKAGES.length),
  enrollment: z.enum(['observe', 'prepare']), source: sourceConfig,
  updates: z.strictObject({ policy: z.enum(['manual', 'patch']), sdkRange: range, peers: peerRanges }),
  validation: z.strictObject({
    packageManager: z.enum(['pnpm', 'npm']), packageManagerVersion: version, lockfile: file,
    scripts: z.strictObject({ check: scriptName, test: scriptName, build: scriptName }),
  }).refine(v => v.lockfile.split('/').at(-1) === (v.packageManager === 'pnpm' ? 'pnpm-lock.yaml' : 'package-lock.json')),
  delivery: target.optional(), mapping: mapping.optional(),
}).refine(v => new Set(v.packages).size === v.packages.length);
const grant = z.strictObject({
  consumerId: id, repository, configDigest: sha,
  adapterId: id, targetId: id,
  actions: z.array(z.enum(['prepare', 'open-pr', 'merge', 'deliver'])).min(1).max(4),
  gitBranchPrefix: z.string().max(80).regex(/^[a-z][a-z0-9-]*\/$(?![\s\S])/).optional(),
  endpointAllowlist: z.array(url).min(1).max(3), approval: evidence,
}).refine(v => new Set(v.actions).size === v.actions.length &&
  new Set(v.endpointAllowlist).size === v.endpointAllowlist.length && v.approval.kind === 'owner-approval' &&
  v.actions.includes('prepare') && (!v.actions.includes('merge') || v.actions.includes('open-pr')) &&
  (v.actions.includes('open-pr') ? v.gitBranchPrefix !== undefined : v.gitBranchPrefix === undefined));
const readiness = z.strictObject({
  runner: z.enum(['unknown', 'verified']), snapshotReader: z.enum(['unknown', 'verified']),
  evidence: z.array(evidence).max(20),
}).refine(v => (v.runner !== 'verified' || v.evidence.some(e => e.kind === 'workflow')) &&
  (v.snapshotReader !== 'verified' || v.evidence.some(e => e.kind === 'runtime')));
const authority = z.strictObject({
  schemaVersion: z.literal(1), kind: z.literal('authority'), origin,
  scope: z.strictObject({
    owners: z.array(z.string().max(80).regex(/^[A-Za-z0-9][\w.-]*$(?![\s\S])/)).max(10),
    repositories: z.array(repository).max(50),
  }).refine(v => v.owners.length + v.repositories.length > 0 &&
    new Set(v.owners).size === v.owners.length && new Set(v.repositories).size === v.repositories.length),
  grants: z.array(grant).max(50), readiness,
}).refine(v => v.grants.every(g => v.scope.repositories.includes(g.repository) || v.scope.owners.includes(g.repository.split('/')[0])) &&
  new Set(v.grants.map(g => `${g.repository}:${g.consumerId}`)).size === v.grants.length);
const resolvedPackage = z.strictObject({ name: z.enum(SDK_PACKAGES), version: version.nullable(), integrity: integrity.nullable() });
const packageList = z.array(resolvedPackage).max(SDK_PACKAGES.length)
  .refine(v => new Set(v.map(p => p.name)).size === v.length);
const sourceEvidence = z.strictObject({
  commit: commit.nullable(), dirty: z.boolean(), packages: packageList.min(1),
  lockfile: z.strictObject({ state: z.enum(['resolved', 'ambiguous', 'unknown']), path: file.nullable(), digest: sha.nullable() }),
  provenance: z.array(evidence).min(1).max(20),
}).refine(v => v.lockfile.state !== 'resolved' || (v.lockfile.path !== null && v.lockfile.digest !== null &&
  v.provenance.some(e => e.kind === 'lockfile' && e.reference === v.lockfile.path && e.digest === v.lockfile.digest)));
const build = z.strictObject({
  schemaVersion: z.literal(1), kind: z.literal('build'), surface: z.enum(['frontend', 'backend']), buildId: sha, builtAt: timestamp,
  sourceCommit: commit.nullable(), dirty: z.boolean(), packages: packageList,
  provenance: z.array(evidence).min(1).max(20),
});
const release = z.strictObject({
  schemaVersion: z.literal(1), kind: z.literal('release'), version, publishedAt: timestamp.nullable(),
  status: z.enum(['complete', 'incomplete']), packages: packageList.min(1), peers: peerRanges,
  compatibility: z.enum(['unknown', 'verified', 'incompatible']), evidence: z.array(evidence).max(20),
}).refine(v => v.compatibility !== 'verified' || v.evidence.some(e => e.kind === 'workflow'))
  .refine(v => {
    if (v.status !== 'complete') return true;
    // UI first ships in the pending 0.4 minor. Preserve historical seven-package
    // receipts; a newer complete group must include UI, including prereleases.
    const parsed = semver.parse(v.version);
    const expected = parsed.major > 0 || parsed.minor >= 4 ? SDK_PACKAGES : SDK_PACKAGES.filter(name => name !== '@jeremie/chat-ui');
    return v.packages.length === expected.length && v.packages.every(p => expected.includes(p.name) && p.version === v.version && p.integrity !== null)
      && v.evidence.some(e => e.kind === 'registry');
  });
const observation = z.strictObject({
  schemaVersion: z.literal(1), kind: z.literal('observation'), consumerId: id, repository: identity,
  collectedAt: timestamp, lastSuccessAt: timestamp.nullable(),
  state: z.enum(['ok', 'unavailable', 'incomplete', 'error']),
  source: sourceEvidence.nullable(), published: release.nullable(), frontend: build.nullable(), backend: build.nullable(),
  deliveryStatus: z.enum(['none', 'prepared', 'waiting', 'verified', 'blocked', 'unknown']),
  technicalCode: z.enum(['none', 'unreachable', 'permission-denied', 'partial-read', 'validation-failed', 'transport-unknown']),
  evidence: z.array(evidence).max(20), mapping: mapping.optional(),
}).refine(v => (!v.frontend || v.frontend.surface === 'frontend') && (!v.backend || v.backend.surface === 'backend'))
  .refine(v => v.lastSuccessAt === null || Date.parse(v.lastSuccessAt) <= Date.parse(v.collectedAt))
  .refine(v => v.state !== 'ok' || (v.lastSuccessAt === v.collectedAt && v.technicalCode === 'none' &&
    v.source !== null && v.evidence.length > 0))
  .refine(v => v.state === 'ok' || v.technicalCode !== 'none');
const snapshot = z.strictObject({
  schemaVersion: z.literal(1), kind: z.literal('snapshot'), generatedAt: timestamp,
  observations: z.array(observation).max(200),
}).refine(v => new Set(v.observations.map(o => `${o.repository.origin}/${o.repository.repository}:${o.consumerId}`)).size === v.observations.length &&
  v.observations.every(o => Date.parse(o.collectedAt) <= Date.parse(v.generatedAt)));
const assessment = z.strictObject({
  schemaVersion: z.literal(1), kind: z.literal('assessment'), consumer, authority, release,
  source: sourceEvidence, peerVersions,
  checks: z.enum(['unknown', 'passed', 'failed']),
  checksEvidence: z.strictObject({ candidateDigest: sha, provenance: evidence }).nullable(),
  runState: z.enum(['idle', 'active', 'unknown']), operationState: z.enum(['new', 'uncertain']),
}).refine(v => v.checks !== 'passed' || v.checksEvidence?.provenance.kind === 'workflow');
const schemas = Object.freeze({ consumer, authority, release, build, observation, snapshot, assessment });

export class ConsumerContractError extends Error {
  constructor(code) { super(code); this.name = 'ConsumerContractError'; this.code = code; }
}
const fail = code => { throw new ConsumerContractError(code); };
export function parseContract(input) {
  // Never expose Zod messages/paths: rejected input may contain credentials.
  try {
    if (!input || !Object.hasOwn(schemas, input.kind)) fail('INVALID_DOCUMENT_KIND');
    const raw = JSON.stringify(input);
    if (Buffer.byteLength(raw) > MAX_DOCUMENT_BYTES) fail('DOCUMENT_LIMIT');
    const result = schemas[input.kind].safeParse(input);
    if (!result.success) fail('INVALID_CONTRACT_DOCUMENT');
    return result.data;
  } catch (error) {
    if (error instanceof ConsumerContractError) throw error;
    fail('INVALID_CONTRACT_DOCUMENT');
  }
}
function canonical(v) {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
  return JSON.stringify(v);
}
export function consumerDigest(input) {
  const parsed = parseContract(input);
  if (parsed.kind !== 'consumer') fail('EXPECTED_CONSUMER');
  return createHash('sha256').update(canonical(parsed)).digest('hex');
}
export function enrollmentState(config, trustedAuthority) {
  const a = parseContract(trustedAuthority);
  if (a.kind !== 'authority') fail('EXPECTED_AUTHORITY');
  if (config === null) return 'detected';
  const c = parseContract(config);
  if (c.kind !== 'consumer') fail('EXPECTED_CONSUMER');
  const g = matchingGrant(c, a);
  return g ? 'authorized' : 'enrolled';
}
function allowedRepo(a, repo) {
  return a.scope.repositories.includes(repo) || a.scope.owners.includes(repo.split('/')[0]);
}
export function discoveryAllowed(repositoryIdentity, trustedAuthority) {
  const a = parseContract(trustedAuthority);
  if (a.kind !== 'authority') fail('EXPECTED_AUTHORITY');
  const r = identity.safeParse(repositoryIdentity);
  if (!r.success) fail('INVALID_REPOSITORY_IDENTITY');
  return r.data.origin === a.origin && allowedRepo(a, r.data.repository);
}
function matchingGrant(c, a) {
  if (c.repository.origin !== a.origin || !allowedRepo(a, c.repository.repository) || !c.delivery) return null;
  return a.grants.find(g => g.consumerId === c.consumerId && g.repository === c.repository.repository &&
    g.configDigest === consumerDigest(c) && g.targetId === c.delivery.targetId && g.adapterId === c.delivery.adapterId &&
    Object.values(c.delivery.endpoints).every(endpoint => g.endpointAllowlist.includes(endpoint))) ?? null;
}
export function candidateDigest(input) {
  const d = parseContract(input);
  if (d.kind !== 'assessment') fail('EXPECTED_ASSESSMENT');
  return createHash('sha256').update(canonical({
    consumer: d.consumer, release: d.release, source: d.source, peerVersions: d.peerVersions,
  })).digest('hex');
}
export function assessUpdate(input) {
  const d = parseContract(input);
  if (d.kind !== 'assessment') fail('EXPECTED_ASSESSMENT');
  const { consumer: c, authority: a, release: r, source: s } = d;
  const result = (code, extra = {}) => ({ assessmentOnly: true, eligibleToPrepare: false, eligibleToDeliver: false, code, ...extra });
  // This is an offline judgment on caller-supplied evidence, never permission or execution.
  if (d.operationState === 'uncertain') return result('STATUS_ONLY');
  if (c.repository.origin !== a.origin || !allowedRepo(a, c.repository.repository)) return result('REPOSITORY_NOT_ALLOWED');
  if (c.enrollment !== 'prepare') return result('OBSERVE_ONLY');
  const g = matchingGrant(c, a);
  if (!g?.actions.includes('prepare')) return result('PREPARATION_NOT_AUTHORIZED');
  if (c.updates.policy !== 'patch') return result('MANUAL_POLICY');
  if (s.dirty || s.commit === null) return result('SOURCE_NOT_PINNED');
  if (s.lockfile.state !== 'resolved') return result('LOCKFILE_NOT_RESOLVED');
  if (s.lockfile.path !== c.validation.lockfile) return result('LOCKFILE_NOT_EXPECTED');
  if (r.status !== 'complete') return result('RELEASE_INCOMPLETE');
  if (r.compatibility !== 'verified') return result('COMPATIBILITY_NOT_VERIFIED');
  if (c.packages.some(name => !r.packages.some(p => p.name === name))) return result('RELEASE_PACKAGES_MISSING');
  const installed = c.packages.map(name => s.packages.find(p => p.name === name));
  if (installed.some(p => !p?.version || !p.integrity)) return result('SOURCE_PACKAGES_UNRESOLVED');
  const versions = new Set(installed.map(p => p.version));
  if (versions.size !== 1) return result('SOURCE_GROUP_DRIFT');
  const from = [...versions][0], to = r.version;
  if (semver.prerelease(from) || semver.prerelease(to) || semver.parse(from).build.length || semver.parse(to).build.length)
    return result('CUSTOM_OR_PRERELEASE');
  if (from === to) return result('ALREADY_CURRENT');
  if (!semver.gt(to, from)) return result('DOWNGRADE_REFUSED');
  if (semver.diff(from, to) !== 'patch') return result('EXPLICIT_RELEASE_REVIEW_REQUIRED');
  if (!semver.satisfies(to, c.updates.sdkRange)) return result('SDK_RANGE_INCOMPATIBLE');
  const requiredPeers = ['node'];
  if (c.packages.some(p => ['@jeremie/chat-client', '@jeremie/chat-ai-sdk'].includes(p))) requiredPeers.push('ai');
  if (c.packages.includes('@jeremie/chat-hono')) requiredPeers.push('hono');
  if (c.packages.includes('@jeremie/chat-pi')) requiredPeers.push('pi');
  if (c.packages.includes('@jeremie/chat-ui')) requiredPeers.push('react');
  if (requiredPeers.some(name => !r.peers[name] || !c.updates.peers[name])) return result('PEER_REQUIREMENTS_UNKNOWN');
  if (Object.entries(c.updates.peers).some(([name, constraint]) =>
    !d.peerVersions[name] || !semver.satisfies(d.peerVersions[name], constraint)) ||
    requiredPeers.some(name => !d.peerVersions[name] || !semver.satisfies(d.peerVersions[name], r.peers[name]))) return result('PEER_INCOMPATIBLE');
  if (a.readiness.runner !== 'verified') return result('RUNNER_NOT_VERIFIED');
  if (d.checks === 'failed') return result('CHECKS_FAILED');
  if (d.checks !== 'passed') return result('CHECKS_REQUIRED', { eligibleToPrepare: true });
  if (d.checksEvidence.candidateDigest !== candidateDigest(d)) return result('CHECKS_NOT_BOUND', { eligibleToPrepare: true });
  if (!g.actions.includes('deliver')) return result('DELIVERY_NOT_AUTHORIZED', { eligibleToPrepare: true });
  if (a.readiness.snapshotReader !== 'verified') return result('SNAPSHOT_READER_NOT_VERIFIED', { eligibleToPrepare: true });
  if (d.runState !== 'idle') return result('WAIT_FOR_SAFE_HANDOVER', { eligibleToPrepare: true });
  return result('ELIGIBLE_UNDER_DECLARED_EVIDENCE', { eligibleToPrepare: true, eligibleToDeliver: true });
}
export function observationStatus(input, { now, maxAgeSeconds = 900 } = {}) {
  const o = parseContract(input);
  if (o.kind !== 'observation') fail('EXPECTED_OBSERVATION');
  if (!Number.isFinite(now) || !Number.isInteger(maxAgeSeconds) || maxAgeSeconds < 1 || maxAgeSeconds > 86400)
    fail('INVALID_FRESHNESS_INPUT');
  if (Date.parse(o.collectedAt) > now || o.lastSuccessAt === null) return 'unknown';
  if (o.state !== 'ok' || now - Date.parse(o.lastSuccessAt) > maxAgeSeconds * 1000) return 'stale';
  const queriedProofs = [...o.evidence.filter(e => e.kind === 'runtime'),
    ...(o.source?.provenance.filter(e => e.kind === 'lockfile') ?? []),
    ...(o.published?.evidence.filter(e => e.kind === 'registry') ?? [])];
  if (queriedProofs.some(e => Date.parse(e.recordedAt) > now)) return 'unknown';
  if (queriedProofs.some(e => now - Date.parse(e.recordedAt) > maxAgeSeconds * 1000)) return 'stale';
  if (!o.published || o.published.status !== 'complete' || !o.source || !o.frontend || !o.backend ||
    o.evidence.every(e => e.kind !== 'runtime') || o.source.provenance.every(e => e.kind !== 'lockfile') ||
    o.frontend.provenance.every(e => e.kind !== 'build') || o.backend.provenance.every(e => e.kind !== 'build') ||
    o.source.lockfile.state !== 'resolved') return 'unknown';
  if (o.source.dirty || o.frontend.dirty || o.backend.dirty) return 'drift';
  if (o.source.commit === null || o.frontend.sourceCommit === null || o.backend.sourceCommit === null ||
    Date.parse(o.frontend.builtAt) > now || Date.parse(o.backend.builtAt) > now ||
    (o.published.publishedAt !== null && Date.parse(o.published.publishedAt) > now)) return 'unknown';
  if (o.frontend.sourceCommit !== o.source.commit || o.backend.sourceCommit !== o.source.commit) return 'drift';
  const groups = [o.source.packages, o.frontend.packages, o.backend.packages];
  if (groups.some(ps => ps.some(p => p.version === null || p.integrity === null))) return 'unknown';
  const sourceNames = o.source.packages.map(p => p.name).toSorted();
  const runtimeNames = new Set([...o.frontend.packages, ...o.backend.packages].map(p => p.name));
  if ([...runtimeNames].some(name => !sourceNames.includes(name))) return 'drift';
  if (sourceNames.some(name => !runtimeNames.has(name))) return 'unknown';
  if (new Set(o.source.packages.map(p => p.version)).size !== 1) return 'drift';
  let behind = false;
  for (const name of sourceNames) {
    const ps = groups.map(group => group.find(p => p.name === name)).filter(Boolean);
    if (new Set(ps.map(p => `${p.version}:${p.integrity}`)).size !== 1) return 'drift';
    const published = o.published.packages.find(p => p.name === name);
    if (!published) return 'unknown';
    if (ps[0].version !== published.version) {
      if (!semver.gt(published.version, ps[0].version)) return 'drift';
      behind = true;
    } else if (ps[0].integrity !== published.integrity) return 'drift';
  }
  return behind ? 'behind' : 'current';
}
