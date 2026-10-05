# ADR — Une action partagée, pas un framework agentique

Statut : retenu pour l’issue [#33](https://host.tailnet.example/jeremiealcaraz/ai-chat-sdk/issues/33).

## Pourquoi

Le pilote MimiRelation doit appeler la même opération depuis un formulaire et depuis un assistant. Recopier les handlers crée des divergences de validation et d’autorisation. Adopter Agent-Native intégralement imposerait des composants, un runtime et une persistance sans rapport avec le besoin initial.

## Décision minimale

Ajouter **un seul paquet optionnel**, `@jeremie/chat-actions`, au workspace actuel, sans toucher aux contrats de `chat-core`.

```text
endpoint authentifié ─── executeChatAction(action, input, contexte serveur)
                                      ↑
outils de l’adapter ─── toChatTool(action)
```

L’action porte `id`, `version`, description, schémas entrée/sortie, classification lecture/mutation, `authorize` et `execute`. Le handler reste dans l’application. Le contexte readonly porte acteur, ressource, données canoniques, operationId, metadata et abortSignal.

Trois fonctions publiques seulement : définir, exécuter, projeter en outil. `defineChatAction` conserve l’inférence et vérifie les métadonnées ; ce n’est pas un enregistrement global. Les schémas reprennent `ChatToolSchema` et leurs validateurs Standard Schema sync/async. Le paquet ne dépend que de `chat-core` ; il réutilise son erreur d’autorisation pour les transports existants.

Le déroulé est explicite : validation entrée → autorisation → handler → validation sortie. Aucun retry implicite. Des erreurs à message fixe n’exposent ni valeurs privées ni erreurs internes. L’application garde ses diagnostics expurgés. Les autorisations sont obligatoires, même pour les lectures ; une classification ne constitue pas une autorisation.

## Ce qui n’existe pas ici

Pas de registre/découverte d’actions, génération de routes, framework HTTP, couche repository, plugin supplémentaire, middleware chain, ORM, système de logs ou SDK provider. Pas d’API UI/framework ni de domaine MimiRelation. Le mapping de noms d’outils reste un simple objet dans l’adapter existant.

Pas de stockage ou de mécanisme d’approbation : #34 séparera proposition et confirmation humaine. **Le mapping `toChatTool` exécute l’action, il n’en fait pas une proposition.** Les applications ne doivent donc pas exposer leurs mutations sensibles comme outils directs. Une action mutation peut déjà être utilisée par un endpoint humain explicite et testée avec un stockage factice.

`operationId` n’est pas une preuve d’approbation ni une idempotence automatique. La validation d’une sortie se déroule après exécution : si elle échoue, l’effet peut déjà être réalisé. L’annulation est coopérative, sans rollback. Ces limites sont documentées et testées avant l’ajout de persistance en #34.

## Alternatives écartées

- **Tout ajouter dans chat-core** : ferait grossir un contrat utilisé par les consommateurs qui ne souhaitent pas d’actions partagées.
- **Un paquet par responsabilité** : ajouterait inutilement plusieurs couches pour trois fonctions.
- **Un framework de routes/actions auto-découvertes** : trop de magie et de dépendances pour Vite/Astro/Svelte.
- **Dupliquer les tools dans chaque app** : rapide au départ mais aucune parité UI/agent.

## Compatibilité et distribution

Aucun changement d’API des six paquets existants. Le paquet rejoint le fixed release group Changesets et les contrôles API/tarballs/publication existants ; ces scripts listent les packages explicitement. Sa version de travail suit le groupe (`0.3.1`) avec un changeset minor en attente, **sans publier ni modifier les versions déjà sorties**.

Le consommateur externe prouve types, autorisation, validation et parité via des tarballs hors workspace. Une preuve Astro/Svelte avec interface complète reste #36. La réutilisabilité de la définition/exécution ne signifie pas que ce code métier serveur doit être envoyé au navigateur.

## Sources

- Contrats locaux : `packages/chat-core/src/contracts.ts`, `packages/chat-core/src/errors.ts`.
- Règles locales : `docs/package-matrix.md`, `docs/compatibility.md`, `docs/releasing.md`.
- Spécifications officielles consultées : https://standardschema.dev/ (Standard Schema et Standard JSON Schema ; validate sync/async et types entrée/sortie).
- Principe de référence : Agent-Native, actions communes à l’UI et aux tools ; pas de code ou dépendance framework importé.
