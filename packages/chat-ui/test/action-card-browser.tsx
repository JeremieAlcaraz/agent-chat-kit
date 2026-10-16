import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { ChatActionCard, projectChatActionProposal, type ChatActionCardRequest } from "../dist/index.js";
import type { ChatProposal } from "@jeremie/chat-actions";

const raw = (status: ChatProposal["status"] = "proposed", version = 1): ChatProposal => ({ id: "proposal", version, actionId: "save_note", actionVersion: 1,
  scope: { actorId: "PRIVATE-45", resourceId: "PRIVATE-45", conversationId: "PRIVATE-45" }, status, input: { private: "PRIVATE-45" },
  review: { revision: "PRIVATE-45", before: "PRIVATE-45", after: "PRIVATE-45" }, expiresAt: 1, output: "PRIVATE-45" });
const snapshot = (status: ChatProposal["status"] = "proposed", version = 1, scopeId = "scope") => projectChatActionProposal(raw(status, version), {
  scopeId, selectPresentation: () => ({ title: "Save fictional note", summary: "A reviewed synthetic proposal", changes: [{ label: "Note", before: "Old", after: "New" }], details: "Reviewed plain details", result: "Saved fictional note" }),
});
const assert = (ok: unknown, text: string) => { if (!ok) throw Error(text); };
const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
async function settle() { await frame(); await frame(); }

/** Programmatic DOM regressions, not a real screen-reader/human recipe or business mutation. */
export async function runActionCardRegressions() {
  const passed: string[] = [], failed: { name: string; reason: string }[] = [];
  async function check(name: string, run: (host: HTMLDivElement, render: (element: React.ReactElement) => void) => Promise<void>) {
    const host = document.createElement("div"); host.style.cssText = "width:320px"; document.body.append(host); const root = createRoot(host);
    const render = (element: React.ReactElement) => flushSync(() => root.render(element));
    try { await run(host, render); passed.push(name); }
    catch (e) { failed.push({ name, reason: e instanceof Error ? e.message : "Unexpected fixture error" }); }
    finally { flushSync(() => root.unmount()); host.remove(); }
  }
  await check("double click, rerender and new proposal version cannot duplicate an outstanding request", async (host, render) => {
    let release!: () => void; const hold = new Promise<void>(resolve => { release = resolve; }); const requests: ChatActionCardRequest[] = [];
    let rejects = 0, reads = 0;
    const confirm = async (request: ChatActionCardRequest) => { requests.push(request); await hold; };
    render(<ChatActionCard snapshot={snapshot()} interactive onConfirm={confirm} onReject={() => { rejects++; }} onCheckStatus={() => { reads++; }} />);
    const button = host.querySelector<HTMLButtonElement>('button[aria-label^="Confirm:"]')!;
    const reject = host.querySelector<HTMLButtonElement>('button[aria-label^="Reject:"]')!;
    const status = host.querySelector<HTMLButtonElement>('button[aria-label^="Check status:"]')!;
    flushSync(() => { button.click(); button.click(); reject.click(); status.click(); });
    assert(requests.length === 1 && rejects === 0 && reads === 0 && Object.isFrozen(requests[0]), "Double/cross-action click or mutable request");
    render(<ChatActionCard snapshot={snapshot("proposed", 2)} interactive onConfirm={confirm} onReject={() => {}} />);
    assert([...host.querySelectorAll("button")].every(b => b.disabled), "New version unlocked while old request outstanding");
    release(); await settle();
    assert(host.querySelector('[data-status="pending"]'), "Old outcome leaked into new version");
    host.querySelector<HTMLButtonElement>('button[aria-label^="Confirm:"]')!.click(); await settle();
    assert(requests.length === 2 && requests[1]?.version === 2, "New reviewed version not addressed explicitly");
    assert(host.querySelector('[data-status="uncertain"]'), "Callback resolve alone claimed success");
  });
  await check("timeout and status failures never replay or reopen a possibly applied proposal", async (host, render) => {
    let writes = 0, reads = 0;
    const props = { snapshot: snapshot(), interactive: true, onConfirm: async () => { writes++; throw Error("PRIVATE-45"); },
      onCheckStatus: async () => { reads++; throw Error("PRIVATE-45"); } };
    render(<ChatActionCard {...props} />); host.querySelector<HTMLButtonElement>('button[aria-label^="Confirm:"]')!.click(); await settle();
    assert(writes === 1 && host.querySelector('[data-status="uncertain"]'), "Write failure not uncertain");
    render(<ChatActionCard {...props} snapshot={snapshot()} />);
    const confirm = host.querySelector<HTMLButtonElement>('button[aria-label^="Confirm:"]')!;
    assert(confirm.disabled, "Rerender re-enabled original write"); confirm.click(); assert(writes === 1, "Repeated write");
    host.querySelector<HTMLButtonElement>('button[aria-label^="Check status:"]')!.click(); await settle();
    assert(reads === 1 && writes === 1 && host.textContent?.includes("No action was resent"), "Status check retried original write");
    assert(!host.textContent?.includes("PRIVATE-45"), "Raw exception/payload leaked");
    render(<ChatActionCard {...props} snapshot={snapshot("applied")} />);
    assert(host.querySelector('[data-status="applied"]') && host.textContent?.includes("Saved fictional note"), "Explicit server outcome not shown");
  });
  await check("rejection is explicit, scope-isolated, and mounts/history never execute callbacks", async (host, render) => {
    let rejects = 0; const reject = () => { rejects++; };
    render(<ChatActionCard snapshot={snapshot()} onReject={reject} />); await settle();
    assert(rejects === 0 && !host.querySelector("button"), "History exposed mutation controls");
    render(<ChatActionCard snapshot={snapshot()} interactive onReject={reject} />);
    host.querySelector<HTMLButtonElement>('button[aria-label^="Reject:"]')!.click(); await settle();
    assert(rejects === 1 && host.querySelector('[data-status="uncertain"]'), "Void callback guessed rejection");
    render(<ChatActionCard snapshot={snapshot("rejected")} interactive onReject={reject} />);
    assert(host.querySelector('[data-status="rejected"]') && !host.querySelector("button"), "Rejected outcome not final");
    render(<ChatActionCard snapshot={snapshot("proposed", 1, "new-scope")} interactive onReject={reject} />);
    assert(!host.querySelector<HTMLButtonElement>('button[aria-label^="Reject:"]')!.disabled, "Old scope contaminated new proposal");
    render(<ChatActionCard snapshot={snapshot()} />); await settle(); assert(rejects === 1, "History replayed mutation");
  });
  await check("unmount with outstanding request and remounting history never replay actions", async (host, render) => {
    let release!: () => void, writes = 0;
    const hold = new Promise<void>(resolve => { release = resolve; });
    const confirm = async () => { writes++; await hold; throw Error("PRIVATE-45"); };
    render(<ChatActionCard snapshot={snapshot()} interactive onConfirm={confirm} />);
    host.querySelector<HTMLButtonElement>('button[aria-label^="Confirm:"]')!.click(); await settle();
    render(<div>History screen</div>); release(); await settle();
    render(<ChatActionCard snapshot={snapshot()} onConfirm={confirm} />); await settle();
    assert(writes === 1 && !host.querySelector("button") && !host.textContent?.includes("PRIVATE-45"), "Unmount/history replayed or leaked old request");
  });
  await check("native details, focus and selection survive state/locale refresh; invalid previews stay inert", async (host, render) => {
    render(<ChatActionCard snapshot={snapshot()} />);
    const details = host.querySelector<HTMLDetailsElement>("details")!, summary = host.querySelector<HTMLElement>("summary")!;
    summary.click(); summary.focus(); const text = details.querySelector("p")!.firstChild!;
    const selection = window.getSelection()!, range = document.createRange(); range.setStart(text, 0); range.setEnd(text, 8); selection.removeAllRanges(); selection.addRange(range);
    render(<ChatActionCard snapshot={snapshot("applied")} detailsLabel="Détails" statusLabels={{ applied: "Appliqué" }} />);
    assert(host.querySelector("details") === details && details.open && document.activeElement === summary, "Reading state lost");
    assert(selection.anchorNode === text && selection.toString().length === 8 && host.textContent?.includes("Appliqué"), "Selection/locale lost"); selection.removeAllRanges();
    const missing = projectChatActionProposal(raw(), { scopeId: "scope" }); let called = 0;
    render(<ChatActionCard snapshot={missing} interactive onConfirm={() => { called++; }} />);
    host.querySelector<HTMLButtonElement>('button[aria-label^="Confirm:"]')!.click(); assert(called === 0, "Missing preview allowed confirmation");
  });
  return { passed, failed };
}
