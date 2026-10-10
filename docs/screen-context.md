# Headless screen context (#35)

Optional exports from `@jeremie/chat-core`, no React/provider or transcript store.

`snapshotChatScreen(input, allowedViews)` validates bounded untrusted browser
hints and copies/freezes view, selected IDs, primitive filters, locale/time zone
and tab/conversation/turn IDs. It rejects identity fields, record dumps and
unknown/oversized data. Capture once when a turn starts; route changes update
only the next turn. The application bridge reloads and authorizes canonical data.

`bindChatTurn(serverScope, snapshot)` uses **server-owned** actor/workspace IDs.
`assertChatTurn` rejects events crossing actor, workspace, tab, conversation or
turn. This is binding, not authentication: applications supply trusted scope.

`parseChatPresentationEvent(value, expectedBinding)` validates immutable v1
references, proposal/revision metadata, operation state, invalidation keys and
navigation intents. These are inert data, never generated HTML/JS or execution
permission. `localChatDestination` refuses external/encoded/traversal navigation;
applications still allowlist destinations and authorize referenced records.

Both React and non-React renderers receive the same typed inert forms. A React
renderer renders reference labels as text, e.g. `<a href={ref.destination}>{ref.label}</a>`;
a terminal renderer prints the same label/ID. Neither executes content or calls
a mutation just because a proposal/operation presentation arrived. Actual
operations/proposals remain the existing app-owned action/controller contracts.

ObservableChat transport, cancellation and existing stream event contracts are
unchanged. No automatic persistence or resume endpoint. The five context tests
cover immutable turn snapshots, invalid/oversized hints, cross-scope binding,
external navigation and all five presentation forms; existing core tests remain.
A minor changeset is prepared; no registry release is implied by implementation.
