import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

const references = {
  "portable-contract": "Use ChatStreamEvent as the channel-neutral execution contract.",
  "session-safety": "Use server-owned actor, channel, and conversation identities for session isolation.",
};

export default function registerReferenceLookup(pi: ExtensionAPI) {
  pi.registerTool({
    name: "reference_lookup",
    label: "Reference lookup",
    description: "Look up one approved reference note by key.",
    parameters: Type.Object({
      key: Type.Union([
        Type.Literal("portable-contract"),
        Type.Literal("session-safety"),
      ]),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, _ctx) {
      return {
        content: [{ type: "text", text: references[params.key as keyof typeof references] }],
        details: {},
      };
    },
  });
}
