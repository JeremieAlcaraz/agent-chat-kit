# Compatibility policy

## Versioning

All published packages form one fixed Changesets release group and always share the same version. Consumers may therefore upgrade the platform as one unit.

Before `1.0.0`, minor releases may contain breaking public-contract changes and patch releases remain backward compatible. From `1.0.0`, the project follows Semantic Versioning: breaking public API or wire-protocol changes require a major release, backward-compatible features a minor release, and fixes a patch release.

A breaking change includes:

- removing or narrowing an exported TypeScript contract;
- removing or incompatibly changing a portable execution event, its terminal semantics, or extension rules;
- changing the portable HTTP request/error envelope, default safety limits, or stream semantics;
- changing plugin, bridge, cancellation, or tool execution behavior incompatibly;
- dropping a supported Node, AI SDK, Hono, or Astro major.

## Runtime support

| Surface | Supported range |
| --- | --- |
| Node.js | `>=22.23.1` (CI: active LTS majors 22 and 24) |
| AI SDK peer | `>=7.0.26 <8` |
| Pi SDK peer | `>=1.4.0 <1.5.0` (tested: 1.4.0) |
| Hono peer | `^4.12.0` |
| Astro reference | Astro 7 with `@astrojs/node` 11 |
| React UI peer (optional `chat-ui` only) | `>=18.3.1 <20`; tarball SSR/types at React 18.3.1 and 19.2.7 |
| Module format | ESM with TypeScript declarations |

`@jeremie/chat-ai-sdk` and `@jeremie/chat-client` declare AI SDK as a peer dependency so a consumer owns one runtime version. `@jeremie/chat-pi` follows the same rule for Pi SDK. Provider packages and credentials remain application dependencies.

`@jeremie/chat-core` owns only the minimal channel-neutral execution projection. Runtime-native events and diagnostics remain outside that client-facing contract; adapters may expose reviewed, namespaced, JSON-safe extension events without coupling the core to a provider or agent SDK.

## Compatibility guards

- API Extractor reports under `packages/*/etc/` review exported type changes.
- The strict external fixture installs generated tarballs rather than workspace links and executes the same server-tool/browser-stream lifecycle against AI SDK 7.0.26 and 7.0.31.
- Release policy tests enforce fixed versions, peer ranges, package metadata, Node support, exports, declarations, and embedded JavaScript source maps.
- Gitea CI runs checks, tests, builds, and consumer installation on both supported Node majors. The weekly scheduled run resolves the newest available AI SDK 7 version and executes the external runtime fixture against it.

If a new AI SDK 7 release fails the scheduled runtime matrix, it is not considered supported until the adapter is fixed. After a passing review, `AI_SDK_LATEST_TESTED_VERSION` is advanced to make that version part of the release baseline. The peer range may be narrowed in a patch release when upstream runtime drift cannot be bridged safely.

## Consumer update eligibility

The internal [consumer delivery contract](consumer-delivery.md) evaluates automatic patch eligibility separately from installation or delivery. It requires a complete fixed-group release, exact package versions and integrities, compatible consumer **and candidate** peer ranges, a pinned clean source and externally approved permissions. Pre-1.0 minors, major changes, custom archives and prereleases require explicit review; successful SDK compatibility tests do not authorize consumer deployment.

The additive React UI package does not change existing enrollments or grants. Offline consumer validation recognizes UI and its required React peer. Historical pre-0.4 complete releases retain their seven-package cohort; the pending UI minor (0.4, including prereleases) and later complete releases require all eight packages. A legacy release cannot update a UI package it does not contain. Opting in changes the consumer digest and requires a fresh matching grant; no propagation, collector, enrollment or deployment is activated by these schema additions.

## Source maps

The portable HTTP handler defaults to a 1 MiB body, 100 messages, and normalized request IDs. Consumers that need larger histories must opt in explicitly and should pair that change with tenant quotas and edge rate limiting.

Published tarballs include JavaScript source maps with embedded `sourcesContent` alongside `.d.ts` declarations. Declaration maps are intentionally omitted because source directories are not published; this avoids shipping maps that point to missing files while keeping tarballs small.
