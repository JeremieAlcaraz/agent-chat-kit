# Chat consumer delivery in Pi Work Graph

[Issue #51](https://host.tailnet.example/jeremiealcaraz/ai-chat-sdk/issues/51)
connects the existing chat delivery umbrella to Work Graph. This is developer
observability, not SDK configuration, deployment or a new delivery task.

## Authorized scope

[`.pi/work-graph.json`](../.pi/work-graph.json) initially added three repositories to
`jeremiealcaraz/ai-chat-sdk`, which Work Graph derives implicitly from this
checkout's `origin` remote:

- `jeremiealcaraz/mimihome`
- `jeremiealcaraz/mimirelation`
- `jeremiealcaraz/mimijob`

The approved Observatory extension also adds:

- `jeremiealcaraz/infra-atlas`
- `jeremiealcaraz/mimibook`

The current configuration therefore covers **six repositories**, including the
implicit SDK repository. All use the same forge, `https://host.tailnet.example`. Adding another
repository requires a scope review; the configuration does not discover all
consumers automatically or grant access. Work Graph may also read explicitly
referenced parents and native prerequisites on that same forge.

`maxItems: 500` is the extension's supported upper bound, **shared across the
whole snapshot**, including open and closed issues and encountered references.
The initial complete snapshot contains 244 issues; the default of 250 would
leave only six places of headroom. This remains a finite bound, not a promise
that every future snapshot fits. If the scope grows or a read fails, investigate
the warning rather than treating a partial count as complete. An inaccessible
repository may show a loading error instead of a usable snapshot.

The verification record below applies to the **initial four-repository scope**.
It is not a six-repository completeness/count/TUI proof. The extension's existing
planning/synchronization evidence is preserved in the
[Observatory archive](../plans/epic-chat-consumer-delivery/README.md). Publication
checks validate the current configuration locally with the extension's actual
`readConfig`; no new live snapshot/TUI load or owner-session reload is claimed.

No custom label mapping, credentials or new forge are declared. Use the existing
Tea login `Pi-Issues`, selected with `GITEA_LOGIN=Pi-Issues`. Keep credentials out
of project files and logs. A complete authorized `GITEA_URL`/`GITEA_TOKEN` pair
takes precedence over Tea; avoid accidental overrides when verifying this scope.

## Open and refresh

Launch Pi **from this Git checkout** with the shared Work Graph extension loaded.
If it is not already configured in your harness, Jérémie's existing installation
can be loaded explicitly:

```sh
GITEA_LOGIN=Pi-Issues pi -e ~/code/agents/extensions/pi-work-graph/index.ts
```

Then:

1. Run `/work-graph` (not `/work-graph demo`).
2. Search `/ai-chat-sdk#40`, press Enter, then Escape to clear the search while
   retaining the selection. Press `A` for its context if the full-repository
   view is crowded, then use Right or Space to expand the umbrella and branches.
3. Use arrows and PgUp/PgDown to inspect the tasks. `H` includes closed history.
4. Press `R` to reread Gitea, or close with Escape and reopen `/work-graph`.
   Reopening reloads facts and resets scope to the repository and status to Open;
   return to the umbrella's context when needed.
5. `?` shows warnings. A `+` on a counter means incomplete scope, not extra tasks.

These exploration controls do not claim, relabel or close issues. The extension
also has **separate write controls**: `C` proposes a closure and Enter confirms
it. Do not use those controls for this read-only verification. `O` opens a browser.

The header's Gitea “in progress” indication is repository-wide, not a claim by the
current Pi session. Selecting an issue never assigns it. “Sans statut” means no
status label is present; it must not be changed into Ready or In progress merely
to improve presentation. A closed issue without `status:done` is not a proven
success. A complete child count does not accept or close an epic or umbrella.

## Initial hierarchy (before the Observatory extension)

Parentage comes from exact `Parent umbrella: owner/repo#N` and
`Parent epic: owner/repo#N` declarations in Gitea, not Factory files or inferred
titles. An issue number alone is not an identity: MimiHome #36 and MimiJob #36
are different objects.

| Parent | Local branch | Unique delivery tasks | Initial progress |
| --- | --- | --- | --- |
| ai-chat-sdk #40 | ai-chat-sdk #41 | #42–50 | 0/9 |
| ai-chat-sdk #40 | mimihome #34 | #35–36 | 0/2 |
| ai-chat-sdk #40 | mimirelation #118 | #119–120 | 0/2 |
| ai-chat-sdk #40 | mimijob #36 | #37–38 | 0/2 |

The umbrella has **15 unique descendant tasks**, not 19 items including epics.
Its context contains 20 objects: one umbrella, four epics and fifteen tasks.
Supplementary issue #51 has no delivery parent and does not increase that count.
No existing parentage or status labels are changed by this configuration.

The later Observatory plan adds SDK tasks #52–54, Atlas epic #4/tasks #5–6 and
MimiBook epic #200/tasks #201–202. Its archived 29 entries contain seven epics and
22 tasks; this is a plan inventory, not a freshly loaded Work Graph counter or a
claim that all tasks are ready/done. Refer to the archive and read Gitea for live
status. The initial 15-task/244-issue measurements below are retained as dated
evidence, not updated to invented totals.

## Verification record — 2026-10-14

Verification used the existing local shared extension, Node 26.7.0, Pi 1.1.0,
Tea `Pi-Issues`, the project configuration above and real Gitea data.
The shared extension checkout contains concurrent work; this record certifies
that observed local implementation, not a new release or the owner's active TUI.

| Check | Observed result |
| --- | --- |
| Actual `readConfig` / `loadSnapshot` | Four explicit/implicit repositories; 244 distinct repo-qualified issues |
| Issue inventory | SDK 51, MimiHome 35, MimiRelation 120, MimiJob 38 |
| Completeness | `snapshot.complete === true`, no warnings, 244 < 500 |
| Parentage and identity assertions | Four exact branches, nine SDK tasks, two tasks per consumer, fifteen unique descendants; #51 outside the hierarchy |
| Actual progress implementation | Umbrella 0/15; branches 0/9, 0/2, 0/2, 0/2 |
| Loader HTTP audit | 459 GETs, zero writes, all HTTP 200 |
| Real isolated Pi TUI, 140 × 60 PTY | Umbrella and all four branches visible; each branch unfolded and all fifteen task IDs captured across scrolling frames |
| Refresh and reopening | Three full live loads (open, R, reopen); reopened view returns to Repository/Open; context and children can be explored again |
| TUI HTTP audit | 1,377 GETs, zero write attempts, zero blocked requests, all HTTP 200 |
| Shared extension regressions | 39/39 existing tests pass; `npm run typecheck` passes |
| Scoped repository checks | JSON/configuration and documentation links valid; `git diff --check` passes; SDK/runtime code unchanged |

The TUI used a fresh private Pi profile, an in-memory session, the real extension
loaded explicitly, no other extensions/tools/MCP/skills/context files, and
`--offline` to prevent automatic model catalog activity. No model prompt, browser
opening, claim, status change or closure occurred during exploration. Its fetch
audit forwards real requests and rejects non-GET requests to the target forge.
The owned PTY server was stopped after verification; no owner-session reload or
extension installation was performed.

A first PTY launch with the machine's default tmux configuration timed out during
session restoration before the verification session existed. That dedicated
server was stopped; a distinct server with `-f /dev/null` provided the evidence
above. The unsuccessful launch is not counted as a TUI proof.

Detailed ephemeral evidence on the verification machine:

- `/tmp/ai-chat-sdk-51-check.mjs` and `/tmp/ai-chat-sdk-51-verification.json`:
  assertion recipe and bounded API receipt (no credentials or issue bodies).
- `/tmp/ai-chat-sdk-51-tui-http.jsonl`: method/path/status audit.
- `/tmp/ai-chat-sdk-51-tui-proof.json`: frame assertions and SHA-256 digests of
  captures and the actual extension source files used.
- `/tmp/ai-chat-sdk-51-tui-umbrella.txt`, `...-mimihome.txt`, `...-mimijob.txt`,
  `...-sdk-top.txt`, `...-sdk-bottom.txt`, `...-sdk-tail.txt`,
  `...-relation-verified.txt`, `...-relation-tail.txt`, `...-refresh.txt`,
  `...-closed.txt`, `...-reopened.txt`: actual terminal frames.

The durable summary is this document; `/tmp` evidence is not a portable test
suite and may disappear. Recheck counts as issues are created. The configuration
itself contains only repository names and a numeric bound.

## Findings for the shared extension — agents #141

[agents #141](https://host.tailnet.example/jeremiealcaraz/agents/issues/141)
remains the separate shared-UI task. No extension code is forked or changed here.

- Counters and four-branch hierarchy already work correctly when all repositories
  are configured. Preserve them rather than implementing a replacement counter.
- Repo-qualified IDs appear below titles, but there are no bold `[repo]` badges
  or distinct external-repository accent. The header still says “Repository”
  for a multi-repository scope, without enumerating loaded repositories.
- Searching `/mimirelation#118` showed a match count of one but an empty tree
  (“Aucune issue ouverte”) because the matching epic's ancestor was filtered
  out. Use `/ai-chat-sdk#40` and unfold the tree as a workaround. This is a
  renderer search observation, not missing Gitea parentage; its reproduction is
  `/tmp/ai-chat-sdk-51-tui-relation-search.txt`.
- Complete live data produced no partial-scope warning. Inaccessible repositories,
  deliberate truncation and partial-scope presentation were **not** exercised
  against production for #51; retain the extension's existing negative tests and
  validate the presentation in #141 without broadening permissions.
