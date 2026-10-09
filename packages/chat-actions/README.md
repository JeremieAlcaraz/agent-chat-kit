# @jeremie/chat-actions

Une couche **optionnelle** pour partager une opération entre un endpoint applicatif et un outil du chat. Un noyau de trois fonctions et un contrôleur de propositions optionnel, sans registre ni framework :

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

**`toChatTool` exécute directement l’action autorisée, y compris une mutation.** Ne pas l’utiliser pour exposer une mutation réelle qui exige une revue humaine. Dans ce cas le modèle doit seulement créer une proposition via `createChatApprovalController` ; une voie humaine authentifiée confirme la version exacte. Le contrôleur est optionnel : les trois fonctions existantes gardent leur comportement. Le paquet ne fournit ni authentification HTTP ni base de données.

`operationId` est transmis au handler, mais ne garantit pas l’idempotence à lui seul. Aucun retry, transaction ou rollback automatique. Une annulation est coopérative et ne peut pas annuler une écriture déjà effectuée. De même, une sortie invalide peut être détectée **après** un effet métier : consulter son statut avant tout retry.

## Propositions optionnelles (#34)

`createChatApprovalController({ action, store, scope, authorizeHuman, review })`
expose `propose`, `edit`, `reject` et `confirm`. Un contrôleur correspond à une
seule action ; aucune découverte, registry ou génération d’endpoints.

- `scope(ctx)` projette les identités **canoniques serveur** acteur/ressource/conversation.
- `authorizeHuman(ctx)` vérifie la voie/capacité humaine ; seul `true` autorise.
  Ne jamais lire un `approval=true`, rôle ou drapeau fourni par le modèle/client.
- `review(input, ctx)` est pure : snapshot avant/après et révision de la cible
  capturés ensemble. Les inputs normalisés et previews sont JSON stables ; dates
  sérialisées explicitement. Les normalisations non idempotentes sont refusées
  à la confirmation, plutôt que d’exécuter des arguments différents.
- Le modèle ne reçoit **que** les wrappers de `propose`, pas les mutateurs directs
  ni un outil `confirm`. L’application choisit son schéma de résultat et réutilise
  `defineChatAction` / `toChatTool` (voir le smoke Astro).
- L’édition revalide, actualise le preview/la révision et incrémente la version.
  L’ancienne version ne peut plus être confirmée. TTL par défaut : cinq minutes.
- La confirmation vérifie l’appartenance/version, réautorise l’action, contrôle la
  révision puis réclame `proposed -> applying` par CAS. `operationId` devient l’ID
  stable de la proposition ; `metadata.expectedRevision` est fixé côté contrôleur.
- **Le handler doit contrôler cette révision atomiquement avec son écriture.** Un
  simple snapshot suivi d’un write SQL/PocketBase séparé comporte encore une race.
- `applied` conserve le résultat. Confirmations simultanées/retries renvoient
  `applying`/`applied`, sans réexécution. La voie humaine reste contrôlée, même pour
  consulter ce résultat. Aucun deuxième appel LLM n’est nécessaire.
- Après effet possible, une erreur/cancellation/sortie invalide devient `uncertain`.
  Une panne de stockage du résultat peut laisser `applying`. Ces deux états sont
  **non rejouables automatiquement**. Vérifier/réconcilier au niveau du backend.

### Store et garanties : ne pas confondre mémoire et durabilité

`ChatProposalStore` fournit create/get/list et compareAndSwap atomique sur
`{version,status}`. L’adapter est responsable de la persistence et de l’isolation.
`createMemoryChatProposalStore({maxRecords})` clone les records et teste les races
**dans un processus seulement**. C’est un helper de démo/tests, pas un store de
production : redémarrage/HMR perdent propositions, résultats et protections.

Pour des effets réels, certifier ensemble : store persistant, CAS, autorisation et
révision atomique au write, idempotence via operationId et réconciliation après
crash entre effet et réponse. Une base persistante seule ne suffit pas. Le
contrôleur ne promet ni transaction distribuée, rollback, ni exactly-once durable.
Pour MimiRelation ces preuves restent dans #98/#105 avant branchement aux données
PocketBase ; aucune seconde base SQL n’est nécessaire. Les tests de contrôleur
recréé conservent délibérément le même store mémoire et ne sont pas des crash tests.

## Erreurs

- Refus d’autorisation : `ChatAuthorizationError` de `chat-core`, avec message fixe.
- Propositions : `ChatApprovalError` avec code fixe (`forbidden`, `conflict`, `expired`, `stale`, `not_found`, `invalid_proposal`, `unavailable`, `uncertain`). Erreurs de store/callback expurgées ; pas de cause brute.
- Autres erreurs : `ChatActionError` avec `code` (`invalid_input`, `invalid_output`, `execution_failed`, `cancelled`) et message fixe.

Aucune donnée, issue de schéma, erreur driver ou raison d’annulation brute n’est incluse dans l’erreur publique, même via `cause`. Pour diagnostiquer un backend, journaliser des informations expurgées dans l’application ; le paquet n’installe pas un système de logs. Le transport HTTP existant reste responsable de sa propre réponse d’erreur ; il n’expose pas automatiquement ces codes.

## Validation

```bash
pnpm packages:build
pnpm --filter @jeremie/chat-actions check
pnpm --filter @jeremie/chat-actions test
pnpm packages:consumer
```

Le consommateur externe installe les tarballs, vérifie les types et exécute une lecture et une mutation **factice en mémoire**, directement, via un outil et via proposition/édition/confirmation avec retry sans seconde écriture, sans modèle ni données personnelles. L’exemple Astro/Svelte complet relève de #36.
