# Astro chat reference application

This example is the second independent framework consumer of the shared chat platform.

```text
vanilla browser client (@jeremie/chat-client)
  → Astro POST endpoint
  → @jeremie/chat-http
  → @jeremie/chat-ai-sdk
  → @jeremie/chat-core
  → Astro-owned authentication, bridge, prompt, and tools
```

## Run

```bash
OPENAI_API_KEY=... pnpm --filter @jeremie/astro-chat-example dev
```

Open <http://localhost:3203>. The browser uses AI SDK's framework-neutral chat runtime rather than React.

## Smoke relationnel interactif

Le même exemple possède maintenant `/relations` : formulaire et chatbot partagent
les actions de `@jeremie/chat-actions` pour ajouter, modifier et retirer des contacts.
Le chat prépare des propositions éditables ; seule la confirmation humaine les exécute.
Aucun nouveau framework ou workspace, aucune connexion à MimiRelation.

Depuis la racine du dépôt :

```bash
just smoke-relations
```

Ouvrir **http://127.0.0.1:3203/relations**. Le serveur reste sur loopback et la
commande n’ouvre pas le navigateur. Arrêter la commande avec Ctrl+C.

### Parcours à essayer

1. Ajouter `Morgan Test` par formulaire, avec `morgan@example.test` si souhaité.
2. Dans le chat : `Liste les contacts` → Morgan apparaît.
3. `Ajoute Camille Martin, email camille@example.test, note : Formation à Lyon`.
4. Observer la proposition : Camille n’est **pas encore** dans le carnet. Éditer
   les arguments JSON si souhaité, cliquer **Enregistrer l’édition**, vérifier le
   nouveau avant/après puis **Confirmer cette version**. Camille apparaît une fois.
5. `Modifie Camille Martin, email: camille2@example.test` → proposition, champs
   absents conservés. Confirmer, ou rejeter et constater l’absence de modification.
6. `Supprime Camille Martin` → recherche canonique puis proposition de retrait,
   sans suppression avant confirmation.
7. Modifier Morgan avec son bouton/formulaire : action humaine directe, même validation.
8. Retirer Morgan avec son bouton, puis demander la liste au chat.
9. Cliquer **Réinitialiser** : seuls Alex/Jade Démo restent, avec une nouvelle
   conversation et des champs de formulaire vides.

Les boutons Lister/Ajouter Camille/Retirer Camille **préremplissent** le message ;
cliquer Envoyer pour lister ou préparer une proposition. Les boutons Nouveau chat et Arrêter sont également
utilisables. Une annulation ne peut pas annuler un effet déjà effectué.

### Deux modes clairement séparés

- **Simulé**, disponible et sélectionné par défaut seulement sans clé Clover : aucune clé/coût. Commandes limitées à `Liste…`,
  `Ajoute <nom>[, email …][, note : …]`, `Supprime <nom exact>` (ou Retire/Enlève),
  `Modifie <nom exact>, email: adresse[, note: texte][, nom: nouveau nom]`.
  Valeur vide (`note: ""`, `email: ""`) = effacement explicite. Les séparateurs
  virgule/point-virgule délimitent les champs de cette grammaire finie.
  C’est un modèle factice déterministe qui traverse le vrai transport SSE et les
  mêmes tools/actions serveur ; ce n’est pas une IA capable de langage libre.
- **Clover · GPT-6 Luna**, sélectionné par défaut quand la clé serveur est configurée : API maison
  `https://host.tailnet.example/v1`, protocole Responses, modèle exact
  `gpt-6-luna`. La recette charge les variables serveur de `.env.local` à la racine,
  si présent, ou conserve celles injectées dans l’environnement du lancement.
  `CLOVER_API_KEY` est nécessaire ; aucune clé OpenAI directe n’est utilisée comme
  fallback. Après une modification de configuration, relancer le serveur.
  La clé ne va jamais dans le navigateur. Messages et résultats d’outils partent
  vers Clover. Ne saisir que des données fictives. Sans clé Clover serveur,
  le choix est désactivé et toute requête live forcée échoue sans fallback simulé.
  Le mode choisi manuellement est conservé lors des rafraîchissements du carnet.
  Les appels Responses envoient explicitement `store: false` et rejouent l’historique
  complet, sans `item_reference` dépendant d’un stockage serveur Clover.

Conserver les secrets durables dans 1Password ; `.env.local` n’est qu’une copie
runtime ignorée par Git. Le smoke ne crée ni ne copie aucun secret.

### Limites intentionnelles

Contacts **en mémoire**, partagés entre les onglets de ce serveur, perdus au
redémarrage/HMR serveur. Aucun stockage navigateur ou DB. Maximum 50 contacts ;
noms identiques sans distinction de casse signalés comme déjà présents. Ce n’est
pas une règle de déduplication de production. Reset renouvelle les IDs pour ne
pas réutiliser une cible ancienne. Nouveau chat ne modifie pas les contacts.

Les formulaires/boutons sont des actions humaines directes **uniquement sur les
fixtures**. Le chat n’a que listContacts/proposeAddContact/proposeUpdateContact/
proposeRemoveContact, jamais les mutateurs directs ni confirm/reset. Les cartes
viennent du store serveur, pas d’une affirmation du modèle. Chaque conversation
reçoit une capacité de confirmation hors contexte/outils du modèle. La route
humaine vérifie capacité, conversation, version, autorisation et révision ; édition
invalide l’ancienne version. Confirmation ne rappelle pas le LLM.

Store de propositions **mémoire**, borné : garanties de CAS/double-clic dans le
processus seulement. TTL cinq minutes ; toute modification du carnet rend les
anciennes révisions périmées (choix conservateur de la démo). Après un effet
possible, applying/uncertain ne sont pas rejoués ; vérifier le carnet. Aucune
durabilité après HMR/restart, exactement-une-fois générale, annulation/rollback ou
sécurité multi-utilisateur n’est démontrée. Le garde-fou loopback,
Origin et en-tête custom réduit les accès navigateur accidentels ; il ne remplace
pas une authentification de production. Ne pas publier ce serveur via Tailscale,
Funnel, tunnel ou un host public.

### Tests et structure

```bash
just smoke-relations-test
```

Tests domaine/endpoints et streaming de bout en bout avec fournisseur factice,
sans appel IA facturé. L’exemple projet d’origine reste testé et accessible sur `/`.

- `src/chat/relations.ts` : actions métier, wrappers de proposition, capacité
  humaine par conversation et store mémoire ; frontières/routes explicites.
- `src/chat/relations-simulated-model.ts` : commandes déterministes du mode simulé.
- `src/pages/relations.astro` : UI vanilla, actualisation de la liste après actions.
- `src/pages/api/relations/` : délégations Astro état/action/chat/approval.
- `test/relations.test.ts` : tests isolés de ce smoke.

Suivi : #39 pour updateContact et #34 pour propositions, après [#37](https://host.tailnet.example/jeremiealcaraz/ai-chat-sdk/issues/37).
Ce smoke Astro ne termine pas l’exemple Astro/Svelte plus large prévu en #36.

## Integration comparison

| Consumer | Server integration | Browser integration | Application-owned concerns |
| --- | --- | --- | --- |
| Next reference | Next route exports the portable HTTP handler | `@ai-sdk/react` UI | gift context, prompt, tools, model |
| Hono reference | thin `createHonoChatHandler()` wrapper | curl/API demonstration | project auth, bridge, prompt, tools, model |
| Astro reference | `APIRoute` delegates its standard `Request` | `@jeremie/chat-client` + vanilla DOM | project auth, bridge, prompt, tools, model |

No Astro type or runtime dependency enters the platform packages.
