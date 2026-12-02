# Dépenses administratives — plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** une page « Administratif » où le gestionnaire saisit, corrige et consulte les dépenses imputées au budget administratif de l'année (élèves de l'école × taux administratif).

**Architecture:** collection MongoDB à part `depensesAdministratives`, dépôt et routes `/api/administratif` dédiés ; les aides de lecture multipart et de validation des dépenses de professeurs sont extraites dans un module commun pour être réutilisées, pas recopiées. Le budget se lit dans la fiche de l'année via `calculerRepartition(fiche, [], []).administratif`. Front en JS natif + mg-components, sur le modèle de `saisie.js` (formulaire) et `vue-ensemble.js` (modifier / supprimer dans un `mg-dialog`).

**Tech Stack:** Node 22 ESM, Fastify 5, @fastify/multipart, MongoDB, `node:test`, mg-components 6.33.0.

**Spec:** `docs/superpowers/specs/2026-12-01-depenses-administratives-design.md`

## Global Constraints

- Montants en centimes entiers côté serveur ; affichage via `enEuros`.
- Mêmes règles que les dépenses de professeurs : libellé 1–200 caractères, montant entier de centimes > 0, date `AAAA-MM-JJ` existante, justificatif facultatif (pdf, jpg, jpeg, png, docx, xlsx, 10 Mo au plus), un seul justificatif.
- Le chemin disque (`cheminRelatif`) ne sort jamais de l'API.
- Routes réservées au gestionnaire : ne PAS les ajouter à `ROUTES_PROFESSEUR` (`src/autorisation.js`).
- Aucune couleur en dur dans le CSS/JS : tokens `--mg-b-*` seulement (garde de `test/api/pages.test.js`).
- Rien de l'administratif dans les soldes, la synthèse, la vue d'ensemble, la tranche 2.
- Textes en français, messages d'erreur `{ message, details: { champ } }`.
- `npm test` (séquentiel) reste vert à chaque tâche.

## Review Focus

1. Année sans fiche ou sans élèves de l'école : `budget` et `reste` à `null`, saisie acceptée, la page dit « Budget non calculé ».
2. Dépassement : `reste` négatif rendu tel quel, avertissement affiché, enregistrement accepté.
3. Changer l'année d'une dépense avec justificatif déplace le fichier dans le dossier de la nouvelle année.
4. Un professeur connecté reçoit 403 sur toutes les routes `/api/administratif*`.
5. Une dépense administrative ne change ni `GET /api/synthese` ni `GET /api/annees/:annee`.

---

### Task 1: Extraire les aides communes de saisie d'une dépense

**Files:**
- Create: `src/routes/saisie-depense.js`
- Modify: `src/routes/depenses.js` (supprimer les aides déplacées, les importer)
- Test: `test/api/depenses.test.js` (inchangé, doit rester vert)

**Interfaces:**
- Produces (exports de `src/routes/saisie-depense.js`) :
  `libelleRequis(valeur): string`, `centimesStrictementPositifs(valeur): number`, `dateIsoRequise(valeur): string`, `anneeRequise(valeur): string`, `vueDocument(document | null): { nomOrigine, taille, typeMime } | null`, `lireCorps(requete): Promise<{ champs: Map<string,string>, fichier: null | { tampon, nomOrigine, typeMime } }>`, `rebutSansMasquer(stockage, requete, cheminRelatif): Promise<void>`, `OPTIONS_MULTIPART` (objet passé à `api.register(fastifyMultipart, OPTIONS_MULTIPART)`).

- [ ] **Step 1:** Déplacer les fonctions et constantes telles quelles ; `rebutSansMasquer` prend `stockage` en premier paramètre. `vueDepense` de `depenses.js` utilise `vueDocument`.
- [ ] **Step 2:** Run `npm test` — Expected: même nombre de tests, 0 échec.
- [ ] **Step 3:** Commit `refactor: aides de saisie d'une dépense mises en commun`.

### Task 2: Dépôt et collection `depensesAdministratives`

**Files:**
- Create: `src/depots/depenses-administratives.js`
- Modify: `src/application.js` (`creerDepots` : `depensesAdministratives`), `src/base.js` (index `{ annee: 1 }`), `test/aide/base.js` (ajouter la collection à `COLLECTIONS`, « huit collections » dans le commentaire)
- Test: `test/depots/depenses-administratives.test.js`

**Interfaces:**
- Produces: `creerDepotDepensesAdministratives(db)` → `{ lister({ annee }?): Promise<object[]>` (tri `_id` croissant), `parId(id)`, `creer(depense)`, `modifier(id, champs)`, `supprimer(id) }` — même implémentation que `creerDepotDepenses` sans `professeurId`.

- [ ] **Step 1: Test** `should lister les dépenses d'une année seulement, dans l'ordre de création` : crée 2026, 2027, 2026 ; `lister({ annee: '2026' })` rend les deux de 2026 dans l'ordre ; `parId`, `modifier` (montant), `supprimer` vérifiés.
- [ ] **Step 2:** Run `node --test test/depots/depenses-administratives.test.js` — Expected: FAIL (module absent).
- [ ] **Step 3:** Implémenter, brancher dans `creerDepots` et `creerIndex`.
- [ ] **Step 4:** Run le test puis `npm test` — Expected: PASS.
- [ ] **Step 5:** Commit `feat: dépôt des dépenses administratives`.

### Task 3: Routes `/api/administratif`

**Files:**
- Create: `src/routes/administratif.js`
- Modify: `src/application.js` (`api.register(routesAdministratif, { obtenirDepots, stockage })`)
- Test: `test/api/administratif.test.js`

**Interfaces:**
- Consumes: Task 1 exports, Task 2 dépôt (`depots.depensesAdministratives`), `calculerRepartition` (`src/domaine/repartition.js`), `depots.annees.lire(annee)`, `depots.parametres.lire()`, `stockage.enregistrerDocument({ tampon, nomOrigine, typeMime, annee, idDepense })`, `stockage.deplacerVersAnnee`, `stockage.servirDocument`.
- Produces:
  - `GET /api/administratif?annee=AAAA` (défaut : année courante ; sans année courante ni paramètre → `{ annee: null, budget: null, depense: 0, reste: null, depenses: [] }`) → `{ annee, budget: number|null, depense: number, reste: number|null, depenses: Array<{ _id, annee, date, libelle, montant, document }> }`. `budget` = `calculerRepartition(fiche, [], []).administratif` (null si fiche absente ou `elevesEcole` null).
  - `POST /api/administratif/depenses` multipart (`annee`, `date`, `libelle`, `montant`, `justificatif?`) → 201 + vue.
  - `PUT /api/administratif/depenses/:id` multipart, champs partiels → vue ; déplace le justificatif si l'année change ; remplace et met l'ancien au rebut si nouveau fichier.
  - `DELETE /api/administratif/depenses/:id` → 204 ; justificatif au rebut.
  - `GET /api/administratif/depenses/:id/document` → le fichier ; 404 « Cette dépense n’a pas de justificatif. » sinon.
  - 404 `Cette dépense administrative n’existe pas.` pour un id inconnu.

- [ ] **Step 1: Tests** (fiche 2026 : `elevesEcole: 140`, `TAUX_DEFAUT`, année courante 2026) :
  - `should rendre budget 175000, dépensé et reste après deux dépenses` (15240 + 8520 → depense 23760, reste 151240, liste dans l'ordre).
  - `should garder le budget administratif quand le montant alloué est forcé` (`montantAlloueForce: 800000` → budget 175000).
  - `should rendre budget et reste null sans élèves de l'école, et accepter la saisie`.
  - `should rendre un reste négatif en cas de dépassement` (dépense 200000 → reste -25000).
  - `should enregistrer le justificatif sous 2026/<id>-<nom> sans exposer le chemin`.
  - `should refuser libellé vide, montant 0, date 2026-02-30, fichier .exe` (400, `details.champ` = libelle / montant / date / extension-ou-type comme dans `depenses.test.js`).
  - `should déplacer le justificatif quand l'année change` (PUT annee 2027 → fichier sous `2027/`).
  - `should supprimer la dépense et mettre son justificatif au rebut`.
  - `should servir le justificatif ; 404 sans justificatif ; 404 id inconnu`.
  - `should refuser un professeur connecté (403) sur GET, POST, PUT, DELETE`.
  - `should laisser la synthèse et la fiche de l'année inchangées` (comparer `GET /api/synthese?annee=2026` et `GET /api/annees/2026` avant/après une dépense administrative).
- [ ] **Step 2:** Run `node --test test/api/administratif.test.js` — Expected: FAIL (404 sur les routes).
- [ ] **Step 3:** Implémenter `routesAdministratif(api, { obtenirDepots, stockage })` en suivant `routesDepenses` (validation complète avant disque, disque puis base, défaire le disque si la base échoue).
- [ ] **Step 4:** Run le fichier puis `npm test` — Expected: PASS.
- [ ] **Step 5:** Commit `feat: routes des dépenses administratives`.

### Task 4: Page « Administratif »

**Files:**
- Create: `public/administratif.html`, `public/js/administratif.js`
- Modify: `public/index.html` (carte « Administratif » : « Saisir et suivre les dépenses de fonctionnement de l’école (papier, crayons, livrets…). »), `public/js/commun.js` (entrée `{ page: 'administratif', href: 'administratif.html', libelle: 'Administratif' }` après « Professeur - Saisir une dépense »), `public/commun.css` si besoin (tokens seulement)
- Test: `test/api/pages.test.js`

**Interfaces:**
- Consumes: routes de la Task 3 ; `appel`, `envoyerFormulaire` (`public/js/api.js`) ; `creer`, `enEuros`, `afficherErreur`, `afficherMessage`, `afficherNavigation`, `exigerRole` (`commun.js`) ; `dateDuJour`, `versCentimes`, `depasseLeRestant` (`calculs.js`) ; `GET /api/annees` → `{ annees, anneeCourante }`.

Contenu : sélecteur d'année ; carte budget (« Budget administratif 2026 : 1 750,00 € · Dépensé : … · Reste : … », ou « Budget non calculé : saisissez le nombre d’élèves de l’école dans Administration » avec lien) ; formulaire date / libellé / montant / justificatif facultatif avec avertissement de dépassement ; tableau « Dépenses administratives AAAA » (date, libellé, montant, justificatif en lien `/api/administratif/depenses/:id/document`, boutons Modifier / Supprimer avec nom accessible portant libellé et date, pied « Total ») ; `mg-dialog` de modification (mêmes champs, année comprise) et de confirmation de suppression, comme `vue-ensemble`. Chaque rechargement protégé par un numéro de chargement (la réponse la plus récente gagne).

- [ ] **Step 1: Tests** dans `pages.test.js` :
  - `should servir administratif.html (200, text/html)`.
  - `should proposer Administratif dans le menu du gestionnaire et pas dans celui d'un professeur` (lecture des tables `ENTREES_*` de `commun.js`).
  - `should lier la carte de l'accueil vers administratif.html`.
  - `should n'appeler que /api/administratif et /api/annees` (source de `administratif.js` : aucune occurrence de `/api/depenses` ni `/api/synthese`).
- [ ] **Step 2:** Run `node --test test/api/pages.test.js` — Expected: FAIL.
- [ ] **Step 3:** Implémenter les pages.
- [ ] **Step 4:** Run `npm test` — Expected: PASS (la garde des couleurs incluse).
- [ ] **Step 5:** Vérifier dans Chrome sans tête (`scratchpad/pilote.mjs`, base jetable `suivi-budget-profs-essai`, port 3055) : saisie avec justificatif, modification, suppression, dépassement, année sans fiche ; aucune erreur console. Arrêter le serveur d'essai (PID du port 3055) et supprimer la base d'essai.
- [ ] **Step 6:** Commit `feat: page des dépenses administratives`.

### Task 5: Documentation

**Files:**
- Modify: `README.md` (section du parcours : « Administratif »)

- [ ] **Step 1:** Ajouter un point : budget = élèves de l'école × 12,50 €, saisie et suivi sur la page Administratif, jamais mélangé à l'argent des professeurs.
- [ ] **Step 2:** Commit `docs: dépenses administratives dans le README`.
