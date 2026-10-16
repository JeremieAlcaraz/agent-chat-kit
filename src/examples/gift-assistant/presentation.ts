import { projectAiSdkChatActivity, type ChatActivityRunStatus, type ChatActivitySelectionContext, type ChatActivityUIMessage } from "@jeremie/chat-ui/activity";

/** Only real finish/abort/error evidence may close a message's run. Idle is not success. */
export function giftRunOutcome(event: { isAbort: boolean; isError: boolean; isDisconnect: boolean; finishReason?: string }): ChatActivityRunStatus {
  if (event.isAbort) return "cancelled";
  if (event.isError || event.isDisconnect || event.finishReason === "error") return "failed";
  return event.finishReason === undefined ? "unknown" : "completed";
}

/** Reviewed demo policy: only the read-only tool's bounded interest strings, never arbitrary JSON/errors. */
export function selectGiftActivity(item: ChatActivitySelectionContext) {
  if (item.technicalName === "proposeDemoNote") return { label: "Préparer une proposition", summary: "Préparation seulement : aucune note n’est enregistrée par cet outil." };
  if (item.technicalName !== "readContactInterests") return undefined;
  const output = item.output;
  const interests = output && typeof output === "object" && "interests" in output && Array.isArray(output.interests)
    ? output.interests.filter((v): v is string => typeof v === "string" && v.length > 0 && v.length <= 180).slice(0, 12)
    : undefined;
  return {
    label: "Consulter les centres d’intérêt",
    summary: interests ? `${interests.length} centre(s) d’intérêt consulté(s).` : "Lecture seule · aucune note modifiée.",
    ...(interests?.length ? { details: interests.join("\n") } : {}),
  };
}

export function projectGiftActivity(message: ChatActivityUIMessage, runStatus: ChatActivityRunStatus = "unknown") {
  return projectAiSdkChatActivity(message, { runStatus, selectPresentation: selectGiftActivity });
}

export const giftActivityLabels = {
  label: "Activité de cette réponse", runLabel: "Réponse", detailsLabel: "Voir le résultat", durationLabel: "Durée",
  emptyLabel: "Aucun outil appelé", warningLabel: "Certaines activités n’ont pas pu être reconstituées.",
  statusLabels: { running: "En cours", pending: "Autorisation attendue", completed: "Terminé", failed: "Échec", denied: "Non autorisé", interrupted: "Résultat interrompu", unknown: "Résultat inconnu" },
  runStatusLabels: { running: "En cours", completed: "Terminée", failed: "Échec", cancelled: "Arrêtée", unknown: "Issue inconnue" },
} as const;
