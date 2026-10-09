import { MockLanguageModelV4 } from "ai/test";
type LanguageModelV4CallOptions = Parameters<MockLanguageModelV4["doGenerate"]>[0];
type LanguageModelV4GenerateResult = Awaited<ReturnType<MockLanguageModelV4["doGenerate"]>>;

type Contact = { id: string; name: string; email: string; note: string };
const usage = { inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 0, text: 0, reasoning: 0 } };
function decision(options: LanguageModelV4CallOptions, proposals: boolean): LanguageModelV4GenerateResult {
  const user = options.prompt.filter((message) => message.role === "user").at(-1);
  const text = user?.content.filter((part) => part.type === "text").map((part) => part.text).join(" ") ?? "";
  const lower = text.toLocaleLowerCase("fr");
  const last = options.prompt.at(-1);
  const reply = (message: string): LanguageModelV4GenerateResult => ({
    content: [{ type: "text", text: message }], finishReason: { unified: "stop", raw: "stop" }, usage, warnings: [],
  });
  const call = (toolName: string, input: unknown): LanguageModelV4GenerateResult => ({
    content: [{ type: "tool-call", toolCallId: crypto.randomUUID(), toolName: proposals && toolName !== "listContacts" ? `propose${toolName[0].toUpperCase()}${toolName.slice(1)}` : toolName, input: JSON.stringify(input) }],
    finishReason: { unified: "tool-calls", raw: "tool_calls" }, usage, warnings: [],
  });
  const remove = /^(?:retire|supprime|enlève)\s+(.+?)[.!?]?$/iu.exec(text);
  const update = /^(?:modifie|mets à jour)\s+([^,;]+)(?:[,;]|$)/iu.exec(text);
  if (last?.role === "tool") {
    const part = last.content.at(-1);
    const result = part?.type === "tool-result" && part.output.type === "json" ? part.output.value as unknown as {
      contacts?: Contact[]; contact?: Contact; created?: boolean; removed?: boolean; updated?: boolean; proposal?: { status: string };
    } : undefined;
    if (result?.proposal) return reply("Proposition préparée, pas encore exécutée. Édite-la puis confirme-la dans la carte, ou rejette-la. Aucun contact n’a été modifié.");
    if (result?.contacts && (remove || update)) {
      const name = (remove?.[1] ?? update?.[1] ?? "").trim().replace(/[.!?]$/u, "").toLocaleLowerCase("fr");
      const matches = result.contacts.filter((contact) => contact.name.toLocaleLowerCase("fr") === name);
      if (matches.length !== 1) return reply("Je ne trouve pas de correspondance unique. Précise le nom exact ; je ne change rien. Rien n’a été supprimé.");
      if (remove) return call("removeContact", { id: matches[0].id });
      // Deliberately finite grammar, not a pretend language-understanding engine.
      const patch: Record<string, string> = {};
      for (const segment of text.slice(update![0].length).split(/[,;]/u)) {
        const field = /^\s*(nom|email|note)\s*[:=]\s*(.*?)\s*$/iu.exec(segment);
        if (!field) return reply("Mode simulé : Modifie Nom exact, email: adresse, note: texte, nom: nouveau nom. Une valeur vide efface email/note.");
        patch[field[1].toLocaleLowerCase("fr") === "nom" ? "name" : field[1].toLocaleLowerCase("fr")] = field[2] === '""' ? "" : field[2];
      }
      if (!Object.keys(patch).length) return reply("Indique les champs à modifier après une virgule, par exemple email: adresse.");
      return call("updateContact", { id: matches[0].id, patch });
    }
    if (result?.contacts) return reply(result.contacts.map((contact) => `• ${contact.name} — ${contact.email || "sans email"}${contact.note ? ` — ${contact.note}` : ""}`).join("\n") || "Le carnet fictif est vide.");
    if (result?.created !== undefined) return reply(result.created ? `Contact fictif ajouté : ${result.contact?.name}.` : `Ce contact existe déjà : ${result.contact?.name}.`);
    if (result?.updated !== undefined) return reply(result.updated ? `Contact fictif modifié : ${result.contact?.name}.` : "Contact introuvable ou nom déjà utilisé ; aucune modification.");
    if (result?.removed !== undefined) return reply(result.removed ? `Contact fictif retiré : ${result.contact?.name}.` : "Aucun contact retiré.");
    return reply("L’action n’a pas abouti ; vérifie le carnet. Je ne réessaie pas automatiquement.");
  }
  if (remove || update || /\b(liste|montre|contacts|carnet)\b/iu.test(lower)) return call("listContacts", {});
  const add = /^(?:ajoute|ajouter|crée)\s+(.+)$/iu.exec(text);
  if (add) {
    const email = /[\w.+-]+@[\w.-]+\.[a-z]{2,}/iu.exec(add[1])?.[0] ?? "";
    const note = /(?:note\s*[:=]?\s*)(.+)$/iu.exec(add[1])?.[1]?.trim() ?? "";
    const name = add[1].split(/[,;]|\s+(?:email|avec|note)\b/iu)[0].trim().replace(/[.!?]$/u, "");
    return call("addContact", { name, email, note });
  }
  return reply("Le mode simulé comprend seulement ces commandes : « Liste les contacts », « Ajoute Camille Martin », « Modifie Camille Martin, email: camille@example.test » ou « Retire Camille Martin ». Les contacts sont fictifs.");
}
export function createRelationsSimulatedModel(config: { proposals?: boolean } = {}) {
  const proposals = config.proposals ?? true;
  return new MockLanguageModelV4({
    provider: "relations-simulated", modelId: "fixture-french-commands",
    doGenerate: async (options) => decision(options, proposals),
    doStream: async (options) => {
      const result = decision(options, proposals);
      return {
        stream: new ReadableStream({ start(controller) {
          controller.enqueue({ type: "stream-start", warnings: [] });
          for (const content of result.content) {
            if (content.type === "tool-call") controller.enqueue(content);
            if (content.type === "text") {
              controller.enqueue({ type: "text-start", id: "text" });
              controller.enqueue({ type: "text-delta", id: "text", delta: content.text });
              controller.enqueue({ type: "text-end", id: "text" });
            }
          }
          controller.enqueue({ type: "finish", finishReason: result.finishReason, usage: result.usage });
          controller.close();
        } }),
      };
    },
  });
}
