# Contrat consumer et Observatory — v1

Contrat de données interne au dépôt SDK, suivi par [#46](https://host.tailnet.example/jeremiealcaraz/ai-chat-sdk/issues/46). **Aucun contrôleur, installation, scan réseau, inscription réelle ou déploiement n'est activé par ce document.** Les schémas exécutables sont dans `scripts/lib/consumer-contract.mjs` ; ils ne constituent pas une nouvelle API publiée des packages.

## Découverte ≠ inscription ≠ autorisation

| État | Signification | Droits acquis |
| --- | --- | --- |
| `detected` | Un manifeste/lockfile contient un package `@jeremie/chat-*` dans le périmètre de lecture approuvé. | Aucun droit d'écriture. |
| `enrolled` | Une configuration consumer locale valide précise son identité, sa source et ses validations. | Aucun droit d'écriture ou de livraison. |
| `authorized` | Une autorité **extérieure au consumer**, chargée depuis un canal propriétaire vérifié, possède un grant correspondant à sa configuration exacte. | Seulement les opérations explicitement listées, après les autres garde-fous. |

Le scanner #52 parcourra les dépôts Gitea accessibles dans un périmètre approuvé : origine exacte + owners et/ou dépôts explicites. Un nouvel installateur dans un owner approuvé pourra donc apparaître sans ajout manuel à un registre central. Le registre sera **généré**, pas une seconde liste éditable de consumers. La visibilité dans Atlas ne dépend pas d'une autorisation de mise à jour. Une erreur d'accès n'est pas une preuve de suppression du dépôt.

Aucun `postinstall`, callback d'enregistrement, exécution du code découvert, `latest` installé à l'exécution ou déploiement déduit d'un manifeste. L'authentification Gitea et l'accès réseau effectifs restent nécessaires même si le périmètre déclaratif autorise une lecture.

## Une configuration canonique par consumer

Le fichier proposé est `.chat-sdk.consumer.json`, à la racine du dépôt pour le consumer principal. Pour un monorepo, les consumers supplémentaires ont chacun ce fichier dans leur racine projet ; `projectRoot` reste relatif à la racine du dépôt. Le scanner doit rejeter deux déclarations concurrentes pour le même triplet `(origin, repository, consumerId)` et ne pas choisir arbitrairement entre plusieurs lockfiles. Les racines supplémentaires sont découvertes par les manifests/workspaces, pas par exécution de leurs scripts.

Exemples **illustratifs, non inscrits** :

- [`MimiHome / Heather`](../test/fixtures/consumer-contract/mimihome.consumer.json) ;
- [`MimiJob / Jonquil`](../test/fixtures/consumer-contract/mimijob.consumer.json) ;
- [`MimiRelation / Jasmine`](../test/fixtures/consumer-contract/mimirelation.consumer.json) ;
- [`MimiBook PDF Review / Buttercup`](../test/fixtures/consumer-contract/mimibook.consumer.json).

Leurs domaines `example.test`, scripts, empreintes et dates sont des fixtures. Ne pas les copier comme des cibles certifiées. Toutes sont `observe` + `manual`, sans grant, et ne changent aucun des quatre projets. Leurs associations aux hosts reflètent les déclarations infra ; les empreintes de provenance sont synthétiques.

| Champ consumer | Contrat |
| --- | --- |
| `schemaVersion`, `kind`, `consumerId` | Version `1`, kind `consumer`, identifiant borné et stable. |
| `repository` | Origine HTTPS canonique sans chemin, credentials, query ou fragment ; `owner/repo` explicite. |
| `projectRoot`, `packages` | Racine relative normalisée, sans traversal ; noms SDK connus, uniques, sous-ensemble du groupe publié. |
| `enrollment` | `observe` ou `prepare` : souhait local, pas une permission. |
| `source` | Profil `git` avec branche, ou `live-one-way` avec checkout éditorial et racines miroir/dépendances/données distinctes. |
| `updates` | `manual` ou `patch`, plage SDK et plages peers déclarées. Les versions réellement résolues sont une preuve séparée. |
| `validation` | `pnpm`/`npm`, version exacte du gestionnaire, **un** lockfile canonique relatif au dépôt et noms de scripts `check`/`test`/`build`. Pas de commande shell, env ou token. |
| `delivery` | Optionnelle pour observation seule : adapter/target IDs, trois endpoints HTTPS exacts, drain borné en secondes. |
| `mapping` | Optionnel : service/host IDs issus de l'inventaire infra et provenance. Un mapping absent/inconnu ne crée pas un host fictif. |

Les noms de scripts ne sont pas une attestation de sécurité : un `package.json` peut exécuter du code. #47 doit vérifier la source, utiliser des arguments fixes et isoler les tests **sans credentials d'écriture/déploiement**, même lorsqu'un script porte le nom `test`. Les chemins sont validés lexicalement seulement ; le futur adaptateur doit vérifier leurs types, symlinks, ownership et frontières réelles avant une opération. Une configuration valide ne résout pas un adapter et n'exécute aucun chemin.

### Autorité externe et permissions

[`authority.example.json`](../test/fixtures/consumer-contract/authority.example.json) déclare un périmètre de lecture fictif et **zéro grant**. La version réelle doit venir d'une politique propriétaire hors du dépôt découvert, avec source/empreinte et ownership vérifiés par le contrôleur. Un JSON fourni par le consumer, même valide, ne peut jamais devenir cette autorité.

Un grant associe :

- `consumerId`, dépôt, `configDigest` SHA-256 du JSON consumer validé et canonisé (clés triées, ordre des arrays conservé) ;
- adapter/target IDs et allowlist des URLs **exactes**, sans credentials/query/fragment ;
- actions distinctes : `prepare`, `open-pr`, `merge`, `deliver` ;
- préfixe Git explicitement autorisé si `open-pr` est accordé ; `merge` nécessite aussi `open-pr`, toutes les actions nécessitent `prepare` ;
- référence propriétaire `owner-approval`, empreinte et date. Cette référence seule n'authentifie pas un grant : le chargeur doit prouver son origine et son approbation.

Changer une URL, un script, une racine source ou une policy invalide la liaison du grant. `prepare` n'autorise ni commit/push, création de branche/PR, merge, redémarrage, modification du miroir ni accès aux données. Les droits Gitea réels doivent être aussi limités que ces actions ; pas de token global réunissant lecture, publication de packages et déploiement.

Credentials durables : 1Password, injectés uniquement dans l'étape autorisée. Le consumer ne porte ni valeurs ni références de secrets. Le navigateur ne reçoit ni fichier consumer/authority, chemin local, `.env`, clé serveur ou credentials de registry. Les grants, rapports d'exécution et journaux sont privés et séparés du snapshot observable.

## Compatibilité : préparer un patch, pas forcer une livraison

`assessUpdate()` est un **jugement offline sur les preuves déclarées**, marqué `assessmentOnly: true`. Ses booléens d'éligibilité ne constituent jamais une capability ou une preuve live. Il ne traite pas l'ouverture de PR/merge, qui restent soumis à leurs droits et au futur workflow #47. Il refuse notamment :

1. opération incertaine → `STATUS_ONLY`, sans proposition de rejeu ;
2. dépôt hors périmètre, observation seule, grant absent/modifié, policy manuelle ;
3. source dirty/commit inconnu, lockfile ambigu/inconnu ou différent du lockfile canonique ;
4. release incomplète, intégrité absente, compatibilité non vérifiée, groupe source divergent ;
5. versions prerelease/custom/build metadata, downgrade, minor ou major ;
6. plage SDK incompatible, peer absent/incompatible ou exigences de peers non établies ;
7. runner non vérifié, tests en échec/inconnus, preuve de tests liée à un autre candidat ;
8. droit de livraison absent, lecteur snapshot non vérifié, runs actifs ou inconnus.

La release complète possède tous les packages de son groupe fixe versionné : **sept** pour les versions antérieures à 0.4, **huit** à partir du minor UI 0.4 (prereleases incluses). Les anciens reçus restent valides ; un groupe récent sans `chat-ui` est incomplet. Tous sont à la même version exacte, avec SRI `sha256`/`sha512` valide et preuves registry/workflow. Le contrôleur devra vérifier ces empreintes contre les octets téléchargés ; le schéma valide leur format, pas leur authenticité. La préparation actualise manifests/lockfile avec des **pins exacts** et toutes les couches consommées ensemble ; elle n'installe pas aveuglément une plage ou le dist-tag `latest`.

Avant 1.0, une minor peut casser le contrat : **patch compatible uniquement par défaut**. Une minor/major ou les archives personnalisées MimiRelation exigent une revue et un chemin explicitement autorisé ; même `compatibility: verified` ne transforme pas une minor en patch automatique. Après 1.0, ce profil initial reste patch-only, sans élargissement silencieux.

Les peers sont vérifiés contre les contraintes du consumer **et de la release candidate**. Node est toujours requis ; AI SDK pour `chat-ai-sdk`/`chat-client`, Pi pour `chat-pi`, Hono pour `chat-hono`, React pour `chat-ui`. L'ajout de l'UI change le digest de configuration et exige un nouveau grant correspondant ; aucun consumer n'est inscrit par cette extension du schéma. Une release historique sans UI ne peut pas mettre à jour un consumer qui demande UI. Voir la [politique de compatibilité](compatibility.md) pour la baseline actuelle. Une fixture n'atteste pas les peers réellement installés.

`candidateDigest()` lie les tests à la configuration, source/lockfile/packages, release candidate et versions peers exactes. L'étape d'action doit encore vérifier la provenance du rapport, son digest, les artefacts produits, le HEAD/CAS, le verrou par consumer et les lectures fraîches. Les indicateurs `checks: passed`/`runState: idle` ne se prouvent pas eux-mêmes. Concurrence, journal durable, refus d'un résultat de transport incertain et absence de replay sont à implémenter en #47/#48, pas simulés ici.

## Deux profils runtime, une seule autorité éditoriale

### `git` / livraison immuable

La branche est une référence `refs/heads/<branch>` connue, pas une commande. Le contrôleur prépare dans un espace isolé depuis un commit attendu, sans écraser les edits locaux. Build/test avant publication d'artefacts immuables ; nouvelle génération/stage à part, activation seulement après grant, CAS, drain et preuves de santé/version. Ni Docker ni une nouvelle base ne sont imposés.

### `live-one-way` / checkout canonique → miroir

Pour les hosts live existants, le checkout Marigold reste l'autorité éditoriale ; le miroir Mutagen est reconstructible, non éditable par le contrôleur. La préparation se fait à partir d'une source locale vérifiée et non dirty ; le contrôleur ne pousse pas une correction qui serait écrasée par Mutagen. Dépendances et données sont hors miroir ; les racines runtime sont non imbriquées dans le contrat. Aucune synchronisation de `.env`/secrets/données/Git, aucun `pnpm install` dans un runtime actif, hot-swap de modules chargés ou écriture commerciale de test.

L'installation/stage de dépendances, la coordination du miroir, les hooks et systemd/process-compose appartiennent à l'adaptateur #48. Il doit bloquer les nouveaux runs, attendre un drain borné, ne jamais rejouer tools/confirmations, basculer le code seulement en état sûr et conserver messages/drafts côté frontend. Timeout/inconnu → attendre ou bloquer, pas tuer une conversation pour obtenir un statut vert. Santé/version après bascule ; retour à la génération de **code** précédente seulement, jamais restauration automatique de données.

**MimiRelation** conserve ses pins/source graph, CAS, journal, capabilities bornées et vraie preuve propriétaire HTTPS avant finish/reprise du timer. Le contrat ne réutilise pas un consentement historique et ne crée ni capability shell générale ni autorisation de migration/installation/redémarrage.

## Source, publié, frontend et backend ne sont pas interchangeables

Les kinds de document reconnus sont `consumer`, `authority`, `release`, `build`, `observation`, `snapshot`, `assessment`. Objets stricts à tous les niveaux ; champs inconnus rejetés, pas supprimés silencieusement. JSON ≤ 1 MiB, listes bornées, identifiants et références bornés. Les erreurs publiques sont des **codes techniques fixes**, sans messages Zod, clés refusées ou valeurs brutes. Ce schéma n'est pas un détecteur universel de secrets : les producteurs doivent reconstruire des métadonnées approuvées, jamais exporter des réponses/logs/env/contenus métier bruts dans un champ pourtant typé string.

- **Source** : commit nullable, dirty explicite, packages réellement résolus (version/SRI nullable), état/path/digest du lockfile et provenance. Un manifeste seul n'est pas une preuve de résolution.
- **Release** : version, `publishedAt` nullable, groupe et intégrités, état complet/incomplet, peers et preuves de compatibilité. La version du scanner n'est pas celle du consumer.
- **Build** : `surface: frontend|backend`, `buildId` SHA-256, `builtAt`, commit nullable, dirty, packages réellement intégrés et provenance. Les surfaces ont des empreintes et sous-ensembles SDK **distincts** ; la liste d'un build peut être vide s'il n'intègre aucun package SDK, sans inventer une version frontend. Le futur helper #53 doit calculer l'identité depuis le contenu effectif/artefacts, lockfile et dépendances, y compris pour un build dirty ; **Git HEAD seul ne suffit pas**. Aucun générateur ni endpoint n'est ajouté en #46.
- **Observation** : `collectedAt`, `lastSuccessAt` nullable, état `ok|unavailable|incomplete|error`, quatre couches séparées (`source`, `published`, `frontend`, `backend`), `deliveryStatus`, code technique allowlist et preuves datées `{kind, reference, digest, recordedAt}`.
- **Snapshot** : `generatedAt`, au plus 200 observations uniques par identité ; aucune observation future relativement à sa génération. Le document example montre quatre cibles indisponibles, pas une observation live.

`observationStatus(observation, {now, maxAgeSeconds})` exige une horloge fournie, budget 1–86400 secondes (défaut 900) :

| Statut calculé | Sens |
| --- | --- |
| `unknown` | Succès/commit absent, preuve/surface manquante, résolution inconnue, couverture runtime incomplète ou horloge future. |
| `stale` | Dernier succès/proof registry, lockfile ou runtime trop ancien ; refresh partiel/erreur avec un succès antérieur. Les dernières valeurs sont conservées, pas rendues actuelles. |
| `drift` | Dirty/commit divergent, groupe source divergent, surfaces incohérentes, version en avance/custom ou archive différente à version égale. |
| `behind` | Versions cohérentes entre source et surfaces, mais inférieures au publié complet. |
| `current` | Preuves de lecture fraîches, source/commits cohérents, packages des deux surfaces couvrant la source, versions/SRI concordants avec le publié. **Pas un diagnostic de santé live ni une permission de livrer.** |

L'absence de build backend ne se remplace pas par le frontend. Un build ancien inchangé peut rester servi : `builtAt` n'est pas l'heure d'une lecture runtime fraîche. Une réponse 401/404, timeout ou réseau absent n'est pas traduite en version 0, disparition, rollback ou suppression du consumer.

## Runner et destination snapshot : décision, preuves et limites

### Éléments vérifiés dans les sources locales

- `.gitea/workflows/ci.yml` et `release.yml` déclarent `runs-on: large-runner`, Node 22.23.1/24.18.0, pnpm 11.5.0.
- Infra `hosts/tulip/services/gitea-large-runner/README.md` déclare Tulip/Daisy CT130, runner natif `daisy-large-runner`, `large-runner:host`, capacité 1. Les anciennes déclarations Poppy ne prouvent pas le runner courant.
- Les README/inventories Heather, Jonquil, Jasmine et Buttercup déclarent les quatre applications et leurs frontières miroir/données.
- `~/code/infra-atlas/README.md` déclare le dépôt `jeremiealcaraz/infra-atlas`, Vite localhost:5177 et l'import local `src/infra.generated.json`, sans backend/credentials/appels infra. Le workspace antérieur `infra-graph` a été déplacé ; aucun renommage n'est réalisé par #46.
- `config/release.json` conserve son registry HTTP privé Dandelion. #46 ne migre ni ce registry ni ses secrets ; les URLs observables/authority v1 sont HTTPS.

### Choix v1, sans nouveau serveur

**Destination de lecture choisie : un fichier privé sur Marigold**, `${XDG_STATE_HOME:-$HOME/.local/state}/chat-sdk-observatory/snapshot.v1.json`, répertoire 0700/fichier 0600. L'importeur Node Atlas #5 lit cette copie validée et génère un `src/sdk.generated.json` allowlist, chargé par le frontend comme son snapshot infra existant. En développement local, aucun token navigateur, CORS privé ou nouvelle API n'est nécessaire. Ne pas publier le bundle contenant ces métadonnées privées sur un host public.

Le collecteur #54 prépare un fichier temporaire dans le **même répertoire**, valide l'ensemble et son digest, puis remplace atomiquement la copie courante. Une collecte entièrement échouée conserve la dernière copie ; un snapshot partiel explicitement marqué conserve les dernières preuves et leur fraîcheur réelle. Le lecteur ne doit pas importer un fichier partiellement écrit ou effacer ses données après une erreur. La publication vérifie les permissions effectives et les frontières symlinks/ownership ; une sauvegarde de ce nouvel état n'est pas déclarée existante par cette issue.

Un job Tulip peut produire un artefact privé avec le digest du snapshot, sans déployer les applications. **Le transport Tulip → fichier Marigold, sa rétention/backup et son mécanisme périodique ne sont pas encore certifiés ni autorisés**. Il faudra retenir et prouver un canal borné en #54 (récupération locale d'artefact Gitea privé ou transfert explicitement approuvé), puis un import/refresh Atlas #5. Pas de nouvel endpoint public, serveur permanent, SSH arbitraire ou token Gitea dans le bundle par défaut. La cadence envisagée est 15 minutes + après livraison vérifiée ; elle n'est pas configurée ici.

### Fail-closed aujourd'hui

`readiness.runner` et `readiness.snapshotReader` restent **`unknown`** dans l'exemple d'autorité. La documentation du runner ne prouve ni sa disponibilité ni DNS/Tailscale/TLS, accès Gitea/registry/health/version sur chaque cible ; le README Atlas ne prouve ni le fichier privé effectivement publié ni son chargement. Aucun probe runtime, fichier state, service, timer, upload ou workflow privilégié n'est créé ici.

Avant d'activer la collecte/livraison, #54/#5 et les intégrations applicatives devront produire des preuves read-only bornées de ces accès depuis le runner réel et d'une publication/import privés complets. Marquer `verified` nécessite des références datées/digests `workflow` pour le runner et `runtime` pour le lecteur ; le contrôleur doit en vérifier le contenu/provenance, pas croire les labels. **Ce point reste une certification runtime à effectuer, pas un succès live de #46.**

## Vérifier localement

```sh
pnpm consumers:check                         # six exemples, aucune écriture/réseau
node scripts/check-consumer-contract.mjs --file /chemin/document.json
node --test test/consumer-contract.test.mjs
pnpm check
pnpm test
```

Le CLI est Linux/macOS, lit un fichier régulier borné avec `O_NOFOLLOW`/`O_NONBLOCK`, ne suit pas de symlink final et retourne seulement `{valid, kind, schemaVersion, mode, activation:false}` ou un code fixe. Les parents du chemin ne deviennent pas pour autant un canal de confiance pour une authority. `parseContract` retourne des données allowlist à un appelant Node de confiance ; celui-ci doit vérifier le kind attendu avant import. Atlas n'importe que `snapshot` et ne doit jamais bundler ce module Node ni un document consumer/authority.

Tests : quatre profils + git/npm, découverte par owner sans inscription centrale, grants absents/faux/scopes et liens config exacts, secrets/champs inconnus/URLs/shell/traversal, lockfiles ambigus, peers du consumer et candidat, patch/prerelease/minor/major, groupe incomplet/intégrités, checks liés au candidat, runtime actif/inconnu, status-only, builds distincts/couverture/divergence, timestamps/fraîcheur/erreurs partielles, lectures bornées/symlinks et absence de réseau/écriture de la validation.

## Suite, hors #46

- #52 : découverte et registre généré depuis les dépôts autorisés, sans exécution privilégiée.
- #53 : helper/manifest effectif d'identité frontend/backend, packaging public seulement après revue.
- #54 : lectures et publication privée certifiées, provenance, cadence, timeouts/SSRF/redirects refusés, réconciliation des snapshots partiels.
- #47 : préparation isolée des pins/lockfiles, preuves de tests/build, permissions Git, CAS/verrous/journal ; prepare-only initial.
- #48 : adaptateurs de handover/drain, activation autorisée, santé/version, frontend et rollback de code.
- Atlas #5/#6 : import Node sûr et visualisation read-only, sans credentials ni orchestration.

Références : [Zod 4, strict objects/refinements/ISO dates](https://zod.dev/api), [node-semver](https://github.com/npm/node-semver), [compatibilité](compatibility.md), [publication](releasing.md). Zod et semver sont déjà présents : aucune dépendance, lockfile ou package publié modifié pour ce contrat.
