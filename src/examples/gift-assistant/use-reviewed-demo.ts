"use client";

import { useEffect, useRef, useState } from "react";
import type { ChatActionCardRequest } from "@jeremie/chat-ui";
import { demoSessionSchema, demoStateSchema, type DemoSession, type DemoState } from "./reviewed-demo-contract";

const endpoint = "/api/chat/reviewed";
export function useReviewedDemo(enabled: boolean) {
  const sessionRef = useRef<DemoSession | undefined>(undefined), viewRef = useRef<DemoState | undefined>(undefined);
  const generation = useRef(0), mounted = useRef(true), activeRequests = useRef(0);
  const [session, setSession] = useState<DemoSession>();
  const [view, setView] = useState<DemoState>();
  const [initializing, setInitializing] = useState(enabled), [error, setError] = useState(false), [busy, setBusy] = useState(false);

  async function request(method: "GET" | "POST", s?: DemoSession, data?: unknown) {
    const res = await fetch(endpoint, { method, cache: "no-store", signal: AbortSignal.timeout(15_000),
      headers: { "x-gift-demo": "1", ...(method === "POST" ? { "content-type": "application/json" } : {}),
        ...(s ? { "x-demo-conversation": s.conversationId, "x-demo-human": s.humanToken } : {}) },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    });
    if (!res.ok) throw Error("Demo request not verified");
    return res.json() as Promise<unknown>;
  }
  function adopt(s: DemoSession, candidate: unknown) {
    const next = demoStateSchema.parse(candidate);
    if (next.conversationId !== s.conversationId || next.scopeId !== s.scopeId || next.proposals.some(p => p.scopeId !== s.scopeId)) throw Error("Wrong demo response scope");
    if (!mounted.current || sessionRef.current?.conversationId !== s.conversationId || viewRef.current && next.epoch < viewRef.current.epoch) return;
    viewRef.current = next; setView(next);
  }
  async function initialize() {
    const current = ++generation.current;
    sessionRef.current = undefined; viewRef.current = undefined; setSession(undefined); setView(undefined); setInitializing(true); setError(false);
    try {
      const next = demoSessionSchema.parse(await request("POST", undefined, { op: "session" }));
      if (!mounted.current || generation.current !== current) return;
      sessionRef.current = next; setSession(next); adopt(next, await request("GET", next));
    } catch { if (mounted.current && generation.current === current) setError(true); }
    finally { if (mounted.current && generation.current === current) setInitializing(false); }
  }
  useEffect(() => {
    mounted.current = true;
    if (enabled) void initialize();
    return () => { mounted.current = false; generation.current++; sessionRef.current = undefined; };
    // The mode is fixed for this mounted assistant. No network work on ordinary rerenders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  async function refresh() {
    const s = sessionRef.current; if (!s) return;
    try { adopt(s, await request("GET", s)); if (mounted.current && sessionRef.current === s) setError(false); } catch { if (mounted.current && sessionRef.current === s) setError(true); }
  }
  async function action(op: "confirm" | "reject" | "status", address: ChatActionCardRequest) {
    const s = sessionRef.current;
    const current = viewRef.current?.proposals.find(p => p.id === address.id && p.version === address.version && p.actionId === address.actionId && p.actionVersion === address.actionVersion);
    if (!s || address.scopeId !== s.scopeId || !current) throw Error("Stale demo request");
    activeRequests.current++; setBusy(true);
    try {
      const next = op === "status" ? await request("GET", s) : await request("POST", s, { op, id: address.id, version: address.version });
      if (sessionRef.current !== s) return; // Late response after a new conversation must not replace it.
      adopt(s, next); setError(false);
    } finally { activeRequests.current--; if (mounted.current) setBusy(activeRequests.current > 0); }
  }
  return { session, view, initializing, error, busy, initialize, refresh,
    confirm: (address: ChatActionCardRequest) => action("confirm", address),
    reject: (address: ChatActionCardRequest) => action("reject", address),
    checkStatus: (address: ChatActionCardRequest) => action("status", address),
  };
}
