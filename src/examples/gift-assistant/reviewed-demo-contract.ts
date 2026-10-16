import { z } from "zod";

/** Application transport validation, not a new shared proposal protocol. */
export const demoSessionSchema = z.object({ conversationId: z.uuid(), chatToken: z.uuid(), humanToken: z.uuid(), scopeId: z.string().max(200) }).strict();
export type DemoSession = z.infer<typeof demoSessionSchema>;
const text = (max: number) => z.string().max(max);
export const demoCardSchema = z.object({
  key: text(2048), scopeId: text(200), id: z.uuid(), version: z.number().int().positive(), actionId: z.literal("demoNote"), actionVersion: z.literal(1),
  status: z.enum(["pending", "applying", "applied", "rejected", "expired", "stale", "uncertain", "error"]), title: text(200), summary: text(1000).optional(),
  changes: z.array(z.object({ label: text(200), before: text(1000).optional(), after: text(1000).optional() }).strict()).max(20),
  result: text(2000).optional(), details: text(4000).optional(), reviewable: z.boolean(),
  warnings: z.array(z.enum(["presentation_failed", "invalid_presentation", "change_limit"])).max(3),
}).strict();
export const demoStateSchema = z.object({ conversationId: z.uuid(), scopeId: text(200), epoch: z.number().int().nonnegative(), note: text(180), revision: z.number().int().positive(), proposals: z.array(demoCardSchema).max(40) }).strict();
export type DemoState = z.infer<typeof demoStateSchema>;
export const demoCardLabels = {
  confirmLabel: "Confirmer", rejectLabel: "Refuser", checkStatusLabel: "Vérifier le statut", detailsLabel: "Détails", beforeLabel: "Avant", afterLabel: "Après",
  unavailableLabel: "Non fourni", resultLabel: "Résultat", confirmingLabel: "Confirmation envoyée…", rejectingLabel: "Refus envoyé…", checkingLabel: "Vérification…",
  uncertainLabel: "Ne renvoie pas cette action. Vérifie son statut avant de continuer.", checkFailedLabel: "Le statut n’a pas pu être vérifié. Aucune action n’a été renvoyée.",
  readOnlyLabel: "Historique en lecture seule.", missingPreviewLabel: "Aperçu incomplet : confirmation désactivée.", warningLabel: "L’aperçu n’a pas pu être reconstitué complètement.",
  statusLabels: { pending: "À confirmer", applying: "Application en cours", applied: "Appliqué", rejected: "Refusé", expired: "Expiré", stale: "Proposition périmée", uncertain: "Résultat à vérifier", error: "Demande indisponible ou refusée" },
} as const;
