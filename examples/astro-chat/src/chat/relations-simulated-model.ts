import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";

const usage = {
  inputTokens: { total: 0, noCache: 0, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 0, text: 0, reasoning: undefined },
};

/** Deterministic demo, not an LLM: deliberately limited to the advertised commands. */
export function createRelationsSimulatedModel() {
  return new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      const user = [...prompt].reverse().find((message) => message.role === "user");
      const text = user?.role === "user"
        ? user.content.filter((part) => part.type === "text").map((part) => part.text).join(" ").trim()
        : "";
      const last = prompt.at(-1);
      const toolResult = last?.role === "tool" ? last.content.find((part) => part.type === "tool-result") : undefined;
      const output = toolResult?.output;
      const value = output?.type === "json" ? output.value : undefined;
      const object = value && typeof value === "object" && !Array.isArray(value) ? value : {};
      const tool = (name: string, input: unknown) => ({
        type: "tool-call" as const, toolCallId: crypto.randomUUID(), toolName: name, input: JSON.stringify(input),
      });
      let call: ReturnType<typeof tool> | undefined;
      let reply = "Mode simulé : essaie « Liste les contacts », « Ajoute Camille Martin » ou « Supprime Camille Martin ». Ce mode comprend seulement ces commandes, pas le langage libre.";
      const removeName = /^(?:supprime|retire|enlève)\s+(.+?)[.!?]?$/iu.exec(text)?.[1]?.trim();
      if (toolResult?.toolName === "listContacts" && removeName) {
        const contacts = "contacts" in object && Array.isArray(object.contacts) ? object.contacts : [];
        const matches = contacts.filter((contact) => contact && typeof contact === "object" && "name" in contact
          && String(contact.name).toLocaleLowerCase("fr") === removeName.toLocaleLowerCase("fr"));
        const match = matches[0];
        if (matches.length === 1 && match && typeof match === "object" && "id" in match) call = tool("removeContact", { id: match.id });
        else reply = matches.length ? "Plusieurs contacts correspondent : utilise leurs boutons pour choisir." : `Aucun contact exact « ${removeName} ». Rien n’a été supprimé.`;
      } else if (toolResult?.toolName === "addContact") {
        const contact = "contact" in object ? object.contact : null;
        const name = contact && typeof contact === "object" && "name" in contact ? String(contact.name) : "";
        reply = `${name} : ${"created" in object && object.created ? "ajouté au carnet fictif" : "déjà présent, pas de doublon"}.`;
      } else if (toolResult?.toolName === "removeContact") {
        reply = "removed" in object && object.removed ? "Contact retiré du carnet fictif." : "Contact introuvable ; rien n’a été supprimé.";
      } else if (toolResult?.toolName === "listContacts") {
        const contacts = "contacts" in object && Array.isArray(object.contacts) ? object.contacts : [];
        reply = contacts.length
          ? contacts.map((contact) => contact && typeof contact === "object" && "name" in contact ? String(contact.name) : "").join(", ")
          : "Le carnet fictif est vide.";
      } else if (toolResult) {
        reply = "L’action a échoué. Vérifie le carnet avant de réessayer.";
      } else if (removeName || /^(?:liste|montre|affiche)\b/iu.test(text)) {
        call = tool("listContacts", {});
      } else {
        const addName = /^(?:ajoute|crée)\s+(.+?)(?:\s*[,;]\s*(?:email|note)\s*[:=]?\s*|$)/iu.exec(text)?.[1]?.trim().replace(/[.!?]$/u, "").trim();
        if (addName) {
          const email = /(?:[,;]\s*email\s*[:=]?\s*)([^\s,;]+)/iu.exec(text)?.[1];
          const note = /(?:[,;]\s*note\s*[:=]?\s*)(.+)$/iu.exec(text)?.[1];
          call = tool("addContact", { name: addName, ...(email ? { email } : {}), ...(note ? { note } : {}) });
        }
      }
      return {
        stream: call ? simulateReadableStream({ chunks: [
          call,
          { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage },
        ] }) : simulateReadableStream({ chunks: [
          { type: "text-start", id: "reply" },
          { type: "text-delta", id: "reply", delta: reply },
          { type: "text-end", id: "reply" },
          { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
        ] }),
      };
    },
  });
}
