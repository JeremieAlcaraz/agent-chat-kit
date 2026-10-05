# @jeremie/chat-actions

Une couche **optionnelle** pour partager une opération entre un endpoint applicatif et un outil du chat. Trois fonctions, sans registre ni framework :

- `defineChatAction` : décrire l’opération et ses schémas ;
- `executeChatAction` : valider → autoriser → exécuter → valider le résultat ;
- `toChatTool` : projeter cette même opération en outil `chat-core`.

Le paquet dépend uniquement de `chat-core`. Aucun React, Next.js, Hono, provider, ORM, stockage ou bibliothèque de schémas imposé.

## Exemple : une lecture partagée

```ts
import { z } from "zod"; // Bibliothèque choisie par l’application.
import {
  defineChatAction,
  executeChatAction,
  toChatTool,
  type ChatActionContext,
} from "@jeremie/chat-actions";

type Actor = { id: string };
type Resource = { ownerId: string };
type Context = { displayName: string };

const getPersonName = defineChatAction({
  id: "get_person_name",
  version: 1,
  description: "Lire le nom de la personne sélectionnée.",
  kind: "read",
  inputSchema: z.object({}),
  outputSchema: z.object({ displayName: z.string() }),
  authorize(_input, ctx: ChatActionContext<Actor, Resource, Context>) {
    return ctx.actor.id === ctx.resource.ownerId;
  },
  execute(_input, ctx: ChatActionContext<Actor, Resource, Context>) {
    return { displayName: ctx.context.displayName };
  },
});

// Dans un endpoint authentifié : contexte rechargé et autorisé côté serveur.
const name = await executeChatAction(getPersonName, {}, {
  actor: { id: "alice" },
  resource: { ownerId: "alice" },
  context: { displayName: "Camille" },
  operationId: "request-123",
  metadata: {},
});

// Dans les tools d’un ChatDomainAdapter : exactement le même handler.
const tools = { get_person_name: toChatTool(getPersonName) };
```

L’UI appelle l’endpoint, **pas** une action serveur embarquée dans le navigateur. Le nom de clé dans `tools` reste choisi par l’application ; `id` et `version` identifient le contrat sans découverte ou versionnement automatique.

## Frontière de confiance

L’application fournit l’authentification, le bridge et les données canoniques. `actor`, `resource`, `context`, `operationId` et `metadata` sont des arguments serveur séparés de l’entrée non fiable. L’adaptateur projette le contexte `chat-core` explicitement, sans fusion avec les arguments du modèle. Les champs readonly sont une garantie TypeScript, pas un gel/clonage runtime.

Entrée et sortie implémentent Standard Schema **et** Standard JSON Schema, comme `ChatToolSchema` existant. La validation peut être asynchrone ; ses valeurs normalisées sont utilisées. Pour les outils, privilégier des normalisations idempotentes (trim/defaults) : un runtime provider peut aussi valider les arguments avant l’appel. Les transformations non idempotentes ne doivent pas être utilisées comme effets métier dans les schémas.

`authorize` est obligatoire pour lectures et mutations, réévalué à chaque appel ; seul `true` autorise l’exécution. `kind` décrit l’action : ce n’est ni une permission ni une politique d’approbation.

## Mutations : aucune approbation implicite

**`toChatTool` exécute directement l’action autorisée, y compris une mutation.** Ne pas l’utiliser pour exposer une mutation réelle qui exige une revue humaine. Dans ce cas le modèle doit seulement créer une proposition ; un endpoint de confirmation authentifié appellera `executeChatAction` après revue. Le stockage, la preuve de confirmation et l’idempotence relèvent de l’issue [#34](https://host.tailnet.example/jeremiealcaraz/ai-chat-sdk/issues/34), pas de ce paquet à ce stade.

`operationId` est transmis au handler, mais ne garantit pas l’idempotence à lui seul. Aucun retry, transaction ou rollback automatique. Une annulation est coopérative et ne peut pas annuler une écriture déjà effectuée. De même, une sortie invalide peut être détectée **après** un effet métier : consulter son statut avant tout retry.

## Erreurs

- Refus d’autorisation : `ChatAuthorizationError` de `chat-core`, avec message fixe.
- Autres erreurs : `ChatActionError` avec `code` (`invalid_input`, `invalid_output`, `execution_failed`, `cancelled`) et message fixe.

Aucune donnée, issue de schéma, erreur driver ou raison d’annulation brute n’est incluse dans l’erreur publique, même via `cause`. Pour diagnostiquer un backend, journaliser des informations expurgées dans l’application ; le paquet n’installe pas un système de logs. Le transport HTTP existant reste responsable de sa propre réponse d’erreur ; il n’expose pas automatiquement ces codes.

## Validation

```bash
pnpm packages:build
pnpm --filter @jeremie/chat-actions check
pnpm --filter @jeremie/chat-actions test
pnpm packages:consumer
```

Le consommateur externe installe les tarballs, vérifie les types et exécute une lecture et une mutation **factice en mémoire**, directement et via un outil, sans modèle ni données personnelles. L’exemple Astro/Svelte complet relève de #36.
