# Releasing packages to Gitea

The registry is:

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
pnpm add @jeremie/chat-hono hono       # Hono server
pnpm add @jeremie/chat-client          # framework-neutral browser client
```

## Maintainer workflow

1. Add a changeset for package behavior changes with `pnpm changeset`.
2. Run `pnpm release:version`, review the fixed-version package updates, and commit them.
3. Run the full validation suite.
4. Tag the exact shared package version, for example `v0.1.0`.
5. Push the commit and tag. `.gitea/workflows/release.yml` validates the tag, consumed changesets, package contents, public API reports, and external consumer before publishing.

The repository Actions secret `PACKAGE_TOKEN` must contain a Gitea personal access token with package write permission. The workflow exposes it only as `NODE_AUTH_TOKEN`.

Gitea does not allow replacing an existing package name/version. The publisher is resumable: it skips versions whose registry integrity matches the generated tarball, rejects mismatches, uploads missing packages under a version-specific staging tag, and moves `latest` only after all five versions exist. Never delete and republish a released version; create a new changeset and version instead.
