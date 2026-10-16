"use client";

import type { ContactContext } from "./contact-context";
import { useGiftAssistant } from "./use-gift-assistant";
import { ChatActivityFeed, ChatMessage, ChatActionCard } from "@jeremie/chat-ui";
import { demoCardLabels } from "./reviewed-demo-contract";
import { projectGiftActivity, giftActivityLabels } from "./presentation";
import { Conversation, ConversationContent, ConversationScrollButton } from "@/components/ai-elements/conversation";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { type FormEvent, useId, useState } from "react";
import { SparklesIcon } from "lucide-react";

export function GiftAssistant({ context, reviewedDemo = false }: { context: ContactContext; reviewedDemo?: boolean }) {
  const [input, setInput] = useState("");
  const inputId = useId();
  const { messages, send, status, error, stop, outcomes, requestOutcome, reset, demo } = useGiftAssistant({ context, reviewedDemo });
  const isBusy = status === "streaming" || status === "submitted";
  const unavailable = reviewedDemo && (!demo.session || demo.initializing);
  const suggestions = [
    { label: "Tester Markdown + outil", text: `Consulte les centres d’intérêt de ${context.name}, puis propose trois cadeaux dans un tableau Markdown avec les colonnes idée, raison et budget. Réponds en français.` },
    { label: "Tester une réponse longue", text: `Écris en français un guide détaillé de 800 mots pour choisir un cadeau pour ${context.name}, avec des titres et des listes.` },
    ...(reviewedDemo ? [{ label: "Tester une carte d’action", text: "Prépare une proposition pour noter dans le bloc-note de démonstration de Mila qu’elle aime les carnets artisanaux. N’enregistre rien sans ma confirmation dans la carte." }] : []),
  ];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isBusy || unavailable || !input.trim()) return;
    send(input);
    setInput("");
  }

  return <section className="gift-assistant" lang="fr" aria-label="Chat de démonstration du SDK">
    <header className="flex flex-wrap items-start justify-between gap-3 border-b px-2 py-4">
      <div>
        <div className="flex items-center gap-2"><SparklesIcon className="size-4" aria-hidden="true" /><h1 className="m-0 text-lg font-semibold">Le chat du SDK</h1></div>
        <p className="mb-0 mt-1 text-sm text-muted-foreground">Clover · conversation réelle · {reviewedDemo ? "propositions avec confirmation" : "outils en lecture seule"}</p>
      </div>
      <div className="flex items-center gap-2">
        <Badge variant={isBusy ? "secondary" : "outline"}>{isBusy ? "Réponse en cours" : error ? "Connexion en échec" : requestOutcome === "cancelled" ? "Arrêtée" : "Prêt"}</Badge>
        <Button variant="outline" size="sm" disabled={isBusy || demo.busy || demo.initializing || messages.length === 0} onClick={reset} type="button">Nouvelle conversation</Button>
      </div>
    </header>

    {reviewedDemo && <aside className="sdk-demo-scratchpad" aria-label="Bloc-note fictif de Mila">
      <strong>Bloc-note de test de Mila</strong>
      <p data-demo-note>{demo.initializing ? "Initialisation…" : demo.view?.note || "Aucune note enregistrée."}</p>
      <small>Fictif et jetable · isolé par conversation · perdu au redémarrage / à la nouvelle conversation.</small>
      {demo.error && <div role="alert">Session non vérifiée. Aucune action n’est rejouée. <Button type="button" variant="outline" size="sm" disabled={isBusy || demo.busy || demo.initializing} onClick={reset}>Nouvelle session</Button></div>}
    </aside>}
    <Conversation className="min-h-0 flex-1">
      <ConversationContent className="sdk-chat-messages">
        {messages.length === 0 ? <div className="sdk-chat-welcome">
          <p className="eyebrow">Recette fonctionnelle · {context.name}</p>
          <h2>Écris, envoie, observe.</h2>
          <p>Une vraie conversation avec Clover : réponse progressive, Markdown et résultats d’outils. {reviewedDemo ? "Essaie « Tester une carte d’action », puis confirme ou refuse la proposition. Seul le bloc-note fictif ci-dessus peut changer." : "Aucune note n’est modifiée."}</p>
          <div className="flex flex-wrap gap-2">{suggestions.map(suggestion => <Button key={suggestion.label} variant="outline" type="button" onClick={() => send(suggestion.text)} disabled={isBusy || unavailable}>{suggestion.label}</Button>)}</div>
        </div> : messages.map((message, index) => {
          if (message.role !== "user" && message.role !== "assistant") return null;
          const live = isBusy && index === messages.length - 1 && message.role === "assistant";
          const activity = projectGiftActivity(message, live ? "running" : outcomes[message.id] ?? "unknown");
          const text = message.parts.filter(part => part.type === "text").map(part => part.text).join("\n\n");
          return <div className="sdk-chat-turn" key={message.id} data-message-role={message.role}>
            {activity.items.length > 0 && <ChatActivityFeed snapshot={activity} {...giftActivityLabels} lang="fr" />}
            {(text || message.role === "user") && <ChatMessage role={message.role} content={text} isStreaming={live}
              authorLabel={message.role === "user" ? "Toi" : "Assistant"} streamingLabel="Réponse en cours"
              contentLabel="Contenu du message" tableLabel="Tableau · défilement horizontal" codeLabel="Bloc de code"
              footnoteLabel="Notes de bas de page" footnoteBackLabel="Retour à la référence" taskLabel="Tâche" lang="fr" />}
            {!live && message.role === "assistant" && activity.items.length === 0 && outcomes[message.id] === "cancelled" && <p className="text-sm text-muted-foreground">Réponse arrêtée. Le texte reçu est conservé.</p>}
          </div>;
        })}
        {reviewedDemo && demo.view?.proposals.map(snapshot => <ChatActionCard key={snapshot.key} snapshot={snapshot} interactive
          onConfirm={demo.confirm} onReject={demo.reject} onCheckStatus={demo.checkStatus} {...demoCardLabels} lang="fr" />)}
        {status === "submitted" && <p role="status" className="text-sm text-muted-foreground">Demande envoyée à Clover…</p>}
        {requestOutcome === "cancelled" && messages.at(-1)?.role !== "assistant" && <p role="status" className="text-sm text-muted-foreground">Demande arrêtée avant de recevoir une réponse.</p>}
      </ConversationContent>
      <ConversationScrollButton aria-label="Aller au dernier message" />
    </Conversation>

    <div className="border-t pt-4">
      {error && <p role="alert" className="text-sm text-destructive">La réponse n’a pas pu être reçue. Vérifie la connexion à Clover avant de renvoyer ta demande. Aucun nouvel essai automatique.</p>}
      <form className="flex flex-col gap-2" onSubmit={submit}>
        <label className="text-sm font-medium" htmlFor={inputId}>Ton message à propos de {context.name}</label>
        <Textarea id={inputId} disabled={isBusy || unavailable} maxLength={8000} onChange={event => setInput(event.currentTarget.value)} placeholder="Pose ta question…" rows={2} value={input} />
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">{reviewedDemo ? "Seul le bouton Confirmer peut modifier le bloc-note fictif." : "Aucune écriture · les confirmations viendront séparément."}</span>
          <Button disabled={unavailable || !input.trim() && !isBusy} onClick={isBusy ? () => { void stop(); } : undefined} type={isBusy ? "button" : "submit"}>{isBusy ? "Arrêter" : "Envoyer"}</Button>
        </div>
      </form>
    </div>
  </section>;
}
