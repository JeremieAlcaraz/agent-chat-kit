# Releasing packages to Gitea

Canonical release coordinates live in `config/release.json`. Every release script also accepts environment overrides:

- `GITEA_BASE_URL`
- `GITEA_PACKAGE_OWNER`
- `GITEA_REPOSITORY_NAME`
- `GITEA_REGISTRY_URL`

The default registry is:

```text
http://host.tailnet.example:3000/api/packages/jeremiealcaraz/npm/
```

## Consumer setup

Create a project-level `.npmrc` without committing a token:

```ini
@jeremie:registry=http://host.tailnet.example:3000/api/packages/jeremiealcaraz/npm/
//host.tailnet.example:3000/api/packages/jeremiealcaraz/npm/:_authToken=${GITEA_PACKAGE_TOKEN}
```

Then install only the layers the application needs:

```bash
pnpm add @jeremie/chat-core @jeremie/chat-http @jeremie/chat-ai-sdk ai
pnpm add @jeremie/chat-actions         # optional shared application actions
pnpm add @jeremie/chat-hono hono       # Hono server
pnpm add @jeremie/chat-pi              # Pi agent runtime
pnpm add @jeremie/chat-client          # framework-neutral browser client
pnpm add @jeremie/chat-ui react        # optional React presentation; import its styles.css explicitly
```

## Maintainer workflow

1. Add a changeset for package behavior changes with `pnpm changeset`.
2. Run `pnpm release:version`, review the fixed-version package updates, and commit them.
3. Run the full validation suite and `pnpm release:dry-run`. The dry run validates each generated tarball locally and performs no registry lookup or mutation.
4. Tag the exact shared package version, for example `v0.2.0`.
5. Push the commit and tag. `.gitea/workflows/release.yml` validates the tag, consumed changesets, package contents, public API reports, and external consumer before publishing.

The repository Actions secret `PACKAGE_TOKEN` must contain a least-privilege Gitea personal access token with package read/write permission. The workflow exposes it only to the final read/auth preflight, publish, and verification step, writes npm credentials to a mode-600 file under `RUNNER_TEMP`, removes it on exit, and never prints the token. The preflight proves connectivity and read authentication; the actual publish is the definitive write-permission check. Rotate the secret immediately after suspected disclosure and before deleting any compromised credential.

Gitea does not allow replacing an existing package name/version. The publisher is resumable: it distinguishes a real 404 from registry/auth/network failures, skips versions whose registry integrity matches the generated tarball, rejects mismatches, uploads missing packages under a version-specific staging tag, and moves `latest` only after all eight package versions exist. Version-specific staging tags are retained as an audit trail. Never delete and republish a released version; create a new changeset and version instead.

## Consumer observation and propagation

Publishing packages does not enroll or deploy consumers. The [consumer delivery contract](consumer-delivery.md) separates generated discovery, local enrollment, externally approved Git/delivery actions and private, read-only Atlas snapshots. Only a verified complete fixed-group publication can become an update candidate. Runner connectivity and the private snapshot reader remain unverified until their actual postflight; no collector or propagation job is enabled by this contract.

## Transport security and migration

The default deployment uses plain HTTP inside a private Tailscale network. The security boundary therefore depends on authenticated Tailscale membership, ACLs, and a non-public Gitea listener. Do not expose this registry URL directly to an untrusted network.

For a hostname or HTTPS migration, set the environment overrides above for a dry run first:

```bash
GITEA_BASE_URL=https://code.example.com \
GITEA_PACKAGE_OWNER=platform \
GITEA_REGISTRY_URL=https://code.example.com/api/packages/platform/npm/ \
pnpm release:dry-run
```

After the canonical host changes, update `config/release.json` and package repository metadata in one reviewed release. The release workflow derives npm authentication coordinates from the effective registry URL rather than embedding a hostname.

The npm scope is intentionally not an environment override: changing `@jeremie` changes package identity and requires an explicit manifest rename, compatibility plan, and new package publication.
