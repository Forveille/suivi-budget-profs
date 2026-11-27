# Suivi des dotations des professeurs — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construire un site local permettant à un gestionnaire d'école de saisir les factures des professeurs avec justificatif, de voir le solde restant de chacun, et de passer d'une année scolaire à la suivante avec report au choix.

**Architecture:** Serveur Fastify sur `127.0.0.1:3000` servant des pages HTML statiques et une API JSON. Trois couches : routes → domaine (fonctions pures, testables sans base) → dépôts (accès MongoDB). Les soldes et les reports ne sont jamais stockés, toujours recalculés. Les justificatifs sont des fichiers sur disque référencés en base. Le front est en JavaScript natif habillé par le design system MGDIS, sans build.

**Tech Stack:** Node 22, Fastify 5, driver `mongodb` officiel, MongoDB 7 en conteneur Docker, `node:test` pour les tests, `@mgdis/mg-components` 6.33.0 et `@mgdis/styles` 2.25.0 chargés depuis jsdelivr.

**Spec:** `docs/superpowers/specs/2026-11-27-suivi-budget-profs-design.md`

## Global Constraints

- Racine du projet : `C:\Users\forveille-l\datas\suivi-budget-profs`.
- Toute l'interface et tous les messages d'erreur sont en français. Noms de variables, de fonctions, de fichiers et de collections en français.
- Les montants sont manipulés et stockés **en centimes, en entiers**. Aucun flottant ne touche un montant.
- Le serveur n'écoute que sur `127.0.0.1`, port `3000`.
- Base MongoDB `suivi-budget-profs`, base de test `suivi-budget-profs-test`, URI par défaut `mongodb://127.0.0.1:27017`.
- Front : aucun framework, aucun build, aucune valeur de couleur/espacement/typo en dur — uniquement les tokens `--mg-b-*`. Tout contrôle est un composant `mg-*`. Les formulaires utilisent `mg-form`, jamais `<form>`. Thème clair uniquement.
- CDN : `https://cdn.jsdelivr.net/npm/@mgdis/mg-components@6.33.0/...` et `@mgdis/styles@2.25.0/dist/styles.css`, la feuille de `styles` chargée **après** celle de `mg-components`.
- RGAA AA : `lang="fr"`, titres hiérarchisés, un label sur chaque champ.
- Les erreurs d'API renvoient `{ message, details }` avec un code HTTP juste.
- Aucun fichier de justificatif n'est jamais détruit : il est déplacé vers `documents/<annee>/supprimes/`.
- Tests lancés par `npm test` (`node --test`).

## Review Focus

Cas que la spec implique sans les décrire, et qui mordraient à l'usage. Chaque ligne a son test rattaché à la tâche propriétaire.

1. **Montant saisi au format français** — « 1 234,56 », « 48,90 », espace insécable, virgule. Doit donner 123456 et 4890 centimes ; « 0 », « -5 » et « abc » doivent être refusés avec un message clair. *(Tâche 1)*
2. **MongoDB arrêté** (Docker Desktop éteint) — le serveur doit démarrer quand même et les pages afficher un message expliquant quoi lancer, pas une trace d'erreur. *(Tâche 6)*
3. **Fichier refusé** — extension non autorisée, ou taille supérieure à 10 Mo : réponse 400 lisible, et aucun fichier partiel laissé sur disque. *(Tâche 8)*
4. **Nom de fichier accentué ou exotique** — « Facture Été 2026 (copie).pdf », « ../../etc/passwd » : le fichier est écrit sous un nom sûr, et le téléchargement restitue le nom d'origine accentué correctement. *(Tâches 4 et 8)*
5. **Identifiants et années invalides** — professeur inexistant, dépense inexistante, `?annee=2026` ou `?annee=toto` : 404 ou 400 avec `details`, jamais une erreur 500. *(Tâche 9)*

---

### Task 1: Socle du projet et domaine des montants et des années

**Files:**
- Create: `package.json`, `docker-compose.yml`, `.env.example`, `.gitignore`, `src/domaine/montants.js`, `src/domaine/annees.js`, `src/erreurs.js`
- Test: `test/domaine/montants.test.js`, `test/domaine/annees.test.js`

**Interfaces:**
- Consumes: rien.
- Produces:
  - `src/erreurs.js` : `class ErreurApplicative extends Error` avec `statut: number` et `details: object`; fabriques `erreurValidation(message, details = {})` → statut 400, `erreurIntrouvable(message, details = {})` → 404, `erreurConflit(message, details = {})` → 409.
  - `src/domaine/montants.js` : `enCentimes(saisie: string|number): number`, `enEuros(centimes: number): string`.
  - `src/domaine/annees.js` : `anneeScolairePour(date: Date): string`, `anneePrecedente(annee: string): string`, `anneeSuivante(annee: string): string`, `estAnneeValide(valeur: unknown): boolean`.

- [ ] **Step 1: Initialiser le dépôt et les fichiers de configuration**

`git init`. `package.json` avec `"type": "module"`, `"test": "node --test"`, `"start": "node src/serveur.js"`, dépendances `fastify`, `@fastify/static`, `@fastify/multipart`, `mongodb`, `dotenv`. `.gitignore` ignorant `node_modules/`, `documents/`, `.env`, `sauvegardes/`. `.env.example` avec `MONGO_URI=mongodb://127.0.0.1:27017`, `MONGO_BASE=suivi-budget-profs`, `PORT=3000`, `DOCUMENTS_DIR=./documents`, `SAUVEGARDE_DIR=../sauvegardes-suivi-budget`.

`docker-compose.yml` : service `mongo` image `mongo:7`, port `127.0.0.1:27017:27017`, volume nommé `suivi-budget-profs-donnees` sur `/data/db`, `restart: unless-stopped`.

- [ ] **Step 2: Écrire les tests qui échouent**

```js
// test/domaine/montants.test.js
test('enCentimes accepte le format français', () => {
  assert.equal(enCentimes('48,90'), 4890);
  assert.equal(enCentimes('1 234,56'), 123456);   // espace insécable U+00A0
  assert.equal(enCentimes('1 234,56'), 123456);   // espace ordinaire
  assert.equal(enCentimes('500'), 50000);
  assert.equal(enCentimes('48.90'), 4890);
});
test('enCentimes refuse zéro, négatif et non numérique', () => {
  for (const mauvais of ['0', '-5', 'abc', '', null, '12,345'])
    assert.throws(() => enCentimes(mauvais), (e) => e.statut === 400);
});
test('enEuros formate avec deux décimales et séparateur de milliers', () => {
  assert.equal(enEuros(123456), '1 234,56');
  assert.equal(enEuros(-1200), '-12,00');
  assert.equal(enEuros(0), '0,00');
});

// test/domaine/annees.test.js
test('anneeScolairePour bascule au 1er août', () => {
  assert.equal(anneeScolairePour(new Date('2026-07-31')), '2025-2026');
  assert.equal(anneeScolairePour(new Date('2026-08-01')), '2026-2027');
  assert.equal(anneeScolairePour(new Date('2026-11-27')), '2026-2027');
});
test('anneePrecedente et anneeSuivante', () => {
  assert.equal(anneePrecedente('2026-2027'), '2025-2026');
  assert.equal(anneeSuivante('2026-2027'), '2027-2028');
});
test('estAnneeValide refuse les formats incohérents', () => {
  assert.equal(estAnneeValide('2026-2027'), true);
  for (const mauvais of ['2026', '2026-2028', 'toto', '', null, 20262027])
    assert.equal(estAnneeValide(mauvais), false);
});
```

- [ ] **Step 3: Lancer les tests pour vérifier qu'ils échouent**

Run: `npm test`
Expected: FAIL, modules introuvables.

- [ ] **Step 4: Implémenter `src/erreurs.js`, `src/domaine/montants.js`, `src/domaine/annees.js`**

`enCentimes` normalise les espaces (ordinaires et insécables) et la virgule avant de parser, puis refuse tout ce qui n'est pas un entier strictement positif de centimes — au plus deux décimales. `enEuros` formate à la main depuis l'entier (pas de `toLocaleString` sur un flottant) et garde le signe. `anneeScolairePour` compare le mois à août.

- [ ] **Step 5: Lancer les tests pour vérifier qu'ils passent**

Run: `npm test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat: socle du projet, domaine des montants et des années"
```

---

### Task 2: Calcul des soldes et des reports

**Files:**
- Create: `src/domaine/soldes.js`
- Test: `test/domaine/soldes.test.js`

**Interfaces:**
- Consumes: rien (fonctions pures).
- Produces: `calculerSoldes(dotations, depenses): Record<string, Solde>` où `dotations` est le tableau des dotations **d'un seul professeur** (`{ anneeScolaire, montantInitial, reportActif }`), `depenses` celui de ses dépenses (`{ anneeScolaire, montant }`), et `Solde` vaut `{ anneeScolaire, montantInitial, report, dotation, depense, restant }` (tous en centimes). Également `restantPour(dotations, depenses, annee): number`.

- [ ] **Step 1: Écrire les tests qui échouent**

```js
test('restant = dotation - dépenses, sans report', () => { /* 50000, deux dépenses 30000 et 4890 → restant 15110 */ });
test('un report actif prend le restant réel de l’année précédente', () => { /* 2025-2026 restant 4230 ; 2026-2027 montantInitial 50000 reportActif true → dotation 54230 */ });
test('un report inactif ignore le restant de l’année précédente', () => { /* même jeu, reportActif false → dotation 50000, report 0 */ });
test('les reports s’enchaînent sur trois années', () => { /* report de 2024-2025 vers 2025-2026 vers 2026-2027 */ });
test('un restant négatif se reporte et ampute la dotation suivante', () => { /* restant -1200 reporté → dotation 50000 - 1200 = 48800 */ });
test('reportActif sans dotation l’année précédente donne un report nul', () => { /* report 0, pas d’erreur */ });
test('une année sans dotation mais avec des dépenses donne une dotation nulle et un restant négatif', () => { /* montantInitial 0, depense 4890, restant -4890 */ });
test('calculerSoldes rend une entrée par année connue de l’une ou l’autre liste', () => { /* clés attendues */ });
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `node --test test/domaine/soldes.test.js`
Expected: FAIL.

- [ ] **Step 3: Implémenter `calculerSoldes` et `restantPour` dans `src/domaine/soldes.js`**

Résolution récursive du report avec mémoïsation par année, en partant de l'année demandée et en remontant tant que `reportActif` est vrai et qu'une dotation existe sur l'année précédente. Protection contre une chaîne cyclique ou anormalement longue (garde à 50 années).

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `node --test test/domaine/soldes.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: calcul des soldes et des reports en cascade"
```

---

### Task 3: Règles de clôture d'année

**Files:**
- Create: `src/domaine/cloture.js`
- Test: `test/domaine/cloture.test.js`

**Interfaces:**
- Consumes: `calculerSoldes` (Tâche 2), `anneeSuivante` / `estAnneeValide` (Tâche 1), `erreurValidation` / `erreurConflit` (Tâche 1).
- Produces:
  - `preparerCloture({ anneeSource, professeurs, dotationsParProfesseur, depensesParProfesseur }): { anneeSource, anneeCible, lignes }` où chaque ligne vaut `{ professeurId, nom, prenom, restant, montantPropose }`.
  - `construireDotations({ anneeCible, choix, dotationsExistantes }): Array<Dotation>` où `choix` est `[{ professeurId, montantInitial, reportActif }]`.

- [ ] **Step 1: Écrire les tests qui échouent**

```js
test('preparerCloture ne propose que les professeurs actifs', () => { /* un inactif est absent des lignes */ });
test('preparerCloture pré-remplit le montant avec le montantInitial de l’année source', () => {});
test('preparerCloture expose le restant réel de chaque professeur', () => {});
test('construireDotations rend une dotation par choix, sur l’année cible', () => { /* champs anneeScolaire, montantInitial, reportActif, modifications: [], creeLe */ });
test('construireDotations refuse une année cible qui a déjà des dotations', () => { /* statut 409 */ });
test('construireDotations refuse un montant négatif ou non entier', () => { /* statut 400 */ });
test('construireDotations accepte un montant nul', () => { /* une dotation à 0 est légitime */ });
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `node --test test/domaine/cloture.test.js`
Expected: FAIL.

- [ ] **Step 3: Implémenter `src/domaine/cloture.js`**

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `node --test test/domaine/cloture.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: règles de clôture d'année scolaire"
```

---

### Task 4: Noms et chemins des justificatifs

**Files:**
- Create: `src/domaine/fichiers.js`
- Test: `test/domaine/fichiers.test.js`

**Interfaces:**
- Consumes: `erreurValidation` (Tâche 1).
- Produces: `assainirNomFichier(nom: string): string`, `verifierFichier({ nomOrigine, typeMime, taille }): void` (lève une erreur 400 si refusé), `cheminDocument(anneeScolaire, idDepense, nomOrigine): string`, `cheminRebut(anneeScolaire, nomOrigine, horodatage: Date): string`. Constantes exportées `TAILLE_MAX_OCTETS = 10 * 1024 * 1024` et `EXTENSIONS_AUTORISEES`.

- [ ] **Step 1: Écrire les tests qui échouent**

```js
test('assainirNomFichier neutralise les séparateurs et la remontée de dossier', () => {
  assert.equal(assainirNomFichier('../../etc/passwd'), 'etc-passwd');
  assert.equal(assainirNomFichier('C:\\temp\\facture.pdf'), 'C-temp-facture.pdf');
});
test('assainirNomFichier translittère les accents et les espaces', () => {
  assert.equal(assainirNomFichier('Facture Été 2026 (copie).pdf'), 'Facture-Ete-2026-copie.pdf');
});
test('assainirNomFichier ne rend jamais une chaîne vide', () => { /* '...' → 'document' */ });
test('verifierFichier refuse une extension non autorisée', () => { /* .exe → statut 400 */ });
test('verifierFichier refuse au-delà de 10 Mo', () => { /* statut 400, message citant la taille */ });
test('verifierFichier accepte pdf, jpg, png, docx, xlsx', () => {});
test('cheminDocument préfixe par l’identifiant de la dépense sous l’année', () => {
  assert.equal(cheminDocument('2026-2027', 'abc123', 'Facture Été.pdf'), '2026-2027/abc123-Facture-Ete.pdf');
});
test('cheminRebut range sous supprimes avec un horodatage triable', () => {
  assert.equal(cheminRebut('2026-2027', 'Facture Été.pdf', new Date('2026-11-27T14:30:00Z')),
               '2026-2027/supprimes/20261127-143000-Facture-Ete.pdf');
});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `node --test test/domaine/fichiers.test.js`
Expected: FAIL.

- [ ] **Step 3: Implémenter `src/domaine/fichiers.js`**

Translittération par `normalize('NFD')` puis suppression des diacritiques. Les chemins rendus sont toujours relatifs, en `/`, et ne contiennent jamais `..`.

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `node --test test/domaine/fichiers.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: assainissement des noms et chemins de justificatifs"
```

---

### Task 5: Connexion MongoDB et dépôts

**Files:**
- Create: `src/base.js`, `src/depots/professeurs.js`, `src/depots/dotations.js`, `src/depots/depenses.js`, `src/depots/parametres.js`, `test/aide/base-test.js`
- Test: `test/depots/depots.test.js`

**Interfaces:**
- Consumes: `erreurIntrouvable` (Tâche 1).
- Produces:
  - `src/base.js` : `connecter({ uri, nomBase }): Promise<Db>`, `creerIndex(db): Promise<void>`, `fermer(): Promise<void>`, `estConnectee(): boolean`.
  - `professeurs` : `lister({ actifsSeulement = false })`, `parId(id)`, `creer({ nom, prenom })`, `modifier(id, { nom, prenom, actif })`.
  - `dotations` : `listerParAnnee(annee)`, `listerParProfesseur(professeurId)`, `parProfesseurEtAnnee(professeurId, annee)`, `enregistrer({ professeurId, anneeScolaire, montantInitial, reportActif })`, `modifier(professeurId, annee, champs, motif)`, `insererPlusieurs(dotations)`, `anneesConnues(): Promise<string[]>`.
  - `depenses` : `lister({ annee, professeurId })`, `parId(id)`, `creer(depense)`, `modifier(id, champs)`, `supprimer(id)`, `listerParProfesseur(professeurId)`.
  - `parametres` : `lire()`, `ecrire({ anneeScolaireCourante })`.
  - `test/aide/base-test.js` : `avantChaque(): Promise<Db>` qui connecte sur `suivi-budget-profs-test`, vide les collections et crée les index ; `apresTout(): Promise<void>`.

- [ ] **Step 1: Écrire les tests qui échouent**

Un test par dépôt, contre la base de test : création puis relecture d'un professeur ; `lister({ actifsSeulement: true })` exclut un inactif ; `modifier` d'une dotation empile une entrée dans `modifications` avec le motif, l'ancienne et la nouvelle valeur ; `enregistrer` deux fois le même couple professeur/année lève une erreur de clé dupliquée ; `anneesConnues` rend les années triées sans doublon ; `parId` sur un identifiant inexistant rend `null` ; `parametres.lire()` rend `null` sur base vide.

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `docker compose up -d && node --test test/depots/depots.test.js`
Expected: FAIL.

- [ ] **Step 3: Implémenter `src/base.js` et les quatre dépôts**

`creerIndex` pose l'index unique `(professeurId, anneeScolaire)` sur `dotations` et l'index `(anneeScolaire, professeurId)` sur `depenses`. Les dépôts rendent des objets simples avec `_id` converti en chaîne ; ils ne lèvent pas d'erreur métier, c'est le rôle des routes.

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `node --test test/depots/depots.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: connexion MongoDB, index et dépôts"
```

---

### Task 6: Serveur Fastify, gestion d'erreur et routes professeurs

**Files:**
- Create: `src/serveur.js`, `src/application.js`, `src/routes/professeurs.js`
- Test: `test/api/professeurs.test.js`, `test/api/sante.test.js`

**Interfaces:**
- Consumes: dépôts (Tâche 5), erreurs (Tâche 1).
- Produces: `construireApplication({ db }): FastifyInstance` dans `src/application.js` (utilisé par tous les tests d'API via `app.inject`). `src/serveur.js` lit l'environnement, connecte la base et écoute sur `127.0.0.1`. Route `GET /api/sante` → `{ baseConnectee: boolean }`.

- [ ] **Step 1: Écrire les tests qui échouent**

```js
test('POST /api/professeurs crée un professeur et le rend avec son identifiant', () => { /* 201 */ });
test('POST /api/professeurs refuse un nom vide', () => { /* 400, details.champ === 'nom' */ });
test('GET /api/professeurs?actifs=true exclut les désactivés', () => {});
test('PUT /api/professeurs/:id désactive un professeur', () => {});
test('PUT /api/professeurs/:id sur un identifiant inconnu rend 404', () => {});
// test/api/sante.test.js
test('GET /api/sante rend baseConnectee à false quand la base est absente', () => { /* app construite sans db */ });
test('toute route API rend 503 et un message citant Docker quand la base est absente', () => {
  // Review Focus 2 : message mentionnant « docker compose up -d », pas de trace d'erreur
});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `node --test test/api/professeurs.test.js test/api/sante.test.js`
Expected: FAIL.

- [ ] **Step 3: Implémenter `src/application.js`, `src/serveur.js` et `src/routes/professeurs.js`**

`construireApplication` accepte `db` à `null` : un hook `onRequest` sur `/api/*` (sauf `/api/sante`) rend alors 503 avec le message d'aide. Un `setErrorHandler` traduit `ErreurApplicative` en `{ message, details }` avec son `statut`, et toute autre erreur en 500 générique journalisé. `src/serveur.js` ne quitte pas si la connexion échoue : il démarre avec `db` à `null` et réessaie.

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `node --test test/api/professeurs.test.js test/api/sante.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: serveur Fastify, gestion d'erreur et routes professeurs"
```

---

### Task 7: Routes dotations, paramètres et années

**Files:**
- Create: `src/routes/dotations.js`, `src/routes/parametres.js`, `src/routes/annees.js`
- Modify: `src/application.js` (enregistrement des routes)
- Test: `test/api/dotations.test.js`, `test/api/parametres.test.js`

**Interfaces:**
- Consumes: dépôts (Tâche 5), `estAnneeValide` / `anneeScolairePour` (Tâche 1), `construireApplication` (Tâche 6).
- Produces: `GET /api/dotations?annee=`, `PUT /api/dotations/:professeurId?annee=` (corps `{ montantInitial, reportActif, motif }`), `GET /api/annees` → `{ annees: string[], anneeCourante: string }`, `GET /api/parametres`, `PUT /api/parametres` (corps `{ anneeScolaireCourante }`, sert aussi à l'amorçage).

- [ ] **Step 1: Écrire les tests qui échouent**

```js
test('PUT /api/dotations/:id crée la dotation si elle n’existe pas', () => {});
test('PUT /api/dotations/:id modifie le montant et trace le motif', () => { /* modifications[0] = { champ:'montantInitial', ancienneValeur, nouvelleValeur, motif } */ });
test('PUT /api/dotations/:id refuse un montant négatif', () => { /* 400 */ });
test('PUT /api/dotations/:id refuse une année mal formée', () => { /* 400, Review Focus 5 */ });
test('GET /api/annees rend les années des dotations plus l’année courante, triées', () => {});
test('PUT /api/parametres fixe l’année courante et GET la relit', () => {});
test('GET /api/parametres rend anneeScolaireCourante à null sur base vierge', () => { /* déclenche l’amorçage côté front */ });
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `node --test test/api/dotations.test.js test/api/parametres.test.js`
Expected: FAIL.

- [ ] **Step 3: Implémenter les trois fichiers de routes et les enregistrer**

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `node --test test/api/dotations.test.js test/api/parametres.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: routes dotations, paramètres et années"
```

---

### Task 8: Stockage des justificatifs et routes dépenses

**Files:**
- Create: `src/stockage.js`, `src/routes/depenses.js`
- Modify: `src/application.js`
- Test: `test/stockage.test.js`, `test/api/depenses.test.js`

**Interfaces:**
- Consumes: `cheminDocument` / `cheminRebut` / `verifierFichier` (Tâche 4), dépôt `depenses` (Tâche 5), `enCentimes` (Tâche 1).
- Produces:
  - `src/stockage.js` : `enregistrerDocument({ tampon, nomOrigine, typeMime, anneeScolaire, idDepense }): Promise<Document>` où `Document = { nomOrigine, cheminRelatif, taille, typeMime }`; `mettreAuRebut(cheminRelatif): Promise<void>`; `deplacerVersAnnee(cheminRelatif, nouvelleAnnee): Promise<string>`; `cheminAbsolu(cheminRelatif): string`.
  - Routes : `GET /api/depenses?annee=&professeurId=`, `POST /api/depenses` (multipart), `PUT /api/depenses/:id` (multipart), `DELETE /api/depenses/:id`, `GET /api/depenses/:id/document`.

- [ ] **Step 1: Écrire les tests qui échouent**

```js
// test/stockage.test.js
test('enregistrerDocument écrit sous le chemin attendu et rend ses métadonnées', () => {});
test('mettreAuRebut déplace le fichier sous supprimes sans jamais l’effacer', () => { /* l’ancien chemin n’existe plus, le nouveau existe */ });
test('deplacerVersAnnee déplace le fichier dans le dossier de la nouvelle année', () => {});

// test/api/depenses.test.js
test('POST /api/depenses crée la dépense avec son justificatif', () => { /* 201, document.cheminRelatif renseigné */ });
test('POST /api/depenses accepte une dépense sans justificatif', () => { /* document === null */ });
test('POST /api/depenses impute sur l’année envoyée, pas sur la date de la facture', () => {
  // facture datée 2026-06-15, anneeScolaire '2026-2027' → la dépense est sur 2026-2027
});
test('POST /api/depenses refuse une extension non autorisée et ne laisse aucun fichier', () => { /* 400, dossier inchangé — Review Focus 3 */ });
test('POST /api/depenses refuse un fichier de plus de 10 Mo', () => { /* 400 — Review Focus 3 */ });
test('POST /api/depenses refuse un libellé vide ou un montant nul', () => { /* 400 */ });
test('POST /api/depenses accepte un professeur sans dotation sur l’année', () => { /* 201 — la facture n’est jamais perdue */ });
test('PUT /api/depenses/:id remplaçant le justificatif met l’ancien au rebut', () => {});
test('PUT /api/depenses/:id changeant l’année déplace le fichier', () => {});
test('DELETE /api/depenses/:id supprime la dépense et met son fichier au rebut', () => { /* le fichier existe toujours sous supprimes */ });
test('GET /api/depenses/:id/document restitue le nom d’origine accentué', () => {
  // Review Focus 4 : Content-Disposition en filename* / UTF-8
});
test('GET /api/depenses/:id/document sur une dépense sans justificatif rend 404', () => {});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `node --test test/stockage.test.js test/api/depenses.test.js`
Expected: FAIL.

- [ ] **Step 3: Implémenter `src/stockage.js` et `src/routes/depenses.js`**

Le fichier n'est écrit qu'après validation complète du reste de la dépense, pour qu'un rejet ne laisse rien derrière. `@fastify/multipart` est configuré avec `limits.fileSize = TAILLE_MAX_OCTETS` et le dépassement est traduit en 400. Le téléchargement sert le fichier par l'identifiant de la dépense, jamais par un chemin issu de la requête, et pose `Content-Disposition: attachment; filename*=UTF-8''<nom encodé>`.

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `node --test test/stockage.test.js test/api/depenses.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: stockage des justificatifs et routes dépenses"
```

---

### Task 9: Route de synthèse

**Files:**
- Create: `src/routes/synthese.js`
- Modify: `src/application.js`
- Test: `test/api/synthese.test.js`

**Interfaces:**
- Consumes: `calculerSoldes` (Tâche 2), dépôts (Tâche 5).
- Produces: `GET /api/synthese?annee=` → `{ anneeScolaire, lignes: [{ professeurId, nom, prenom, actif, montantInitial, report, dotation, depense, restant, depenses: [{ _id, date, libelle, montant, document }] }], totaux: { dotation, depense, restant } }`.

- [ ] **Step 1: Écrire les tests qui échouent**

```js
test('GET /api/synthese rend une ligne par professeur avec son détail de dépenses', () => {});
test('GET /api/synthese inclut un professeur désactivé qui porte des dépenses sur l’année', () => {});
test('GET /api/synthese exclut un professeur désactivé sans dotation ni dépense sur l’année', () => {});
test('GET /api/synthese fait apparaître le report dans la dotation', () => { /* report > 0, dotation = montantInitial + report */ });
test('GET /api/synthese totalise dotation, dépensé et restant', () => {});
test('GET /api/synthese sans annee utilise l’année courante', () => {});
test('GET /api/synthese?annee=toto rend 400 avec details', () => { /* Review Focus 5 */ });
test('GET /api/synthese sur une année inconnue rend des lignes vides et des totaux nuls', () => { /* pas 404 */ });
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `node --test test/api/synthese.test.js`
Expected: FAIL.

- [ ] **Step 3: Implémenter `src/routes/synthese.js`**

Charger en une fois les professeurs, toutes les dotations et toutes les dépenses des professeurs concernés (le report exige les années antérieures), puis appeler `calculerSoldes` par professeur. Les dépenses de chaque ligne sont triées par date croissante.

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `node --test test/api/synthese.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: route de synthèse pour la vue d'ensemble"
```

---

### Task 10: Route de clôture d'année

**Files:**
- Create: `src/routes/cloture.js`
- Modify: `src/application.js`
- Test: `test/api/cloture.test.js`

**Interfaces:**
- Consumes: `preparerCloture` / `construireDotations` (Tâche 3), dépôts (Tâche 5).
- Produces: `GET /api/annees/cloture?annee=` → la préparation ; `POST /api/annees/cloture` (corps `{ anneeSource, anneeCible, choix }`) → `{ anneeScolaireCourante, dotationsCreees }`.

- [ ] **Step 1: Écrire les tests qui échouent**

```js
test('GET /api/annees/cloture propose chaque professeur actif avec son restant', () => {});
test('POST /api/annees/cloture crée les dotations et bascule l’année courante', () => {});
test('POST /api/annees/cloture stocke reportActif, pas un montant figé', () => {
  // après clôture, corriger une dépense de l’année source change la dotation de l’année cible
});
test('POST /api/annees/cloture rejouée sur la même année rend 409', () => {});
test('POST /api/annees/cloture refuse une année cible qui n’est pas la suivante', () => { /* 400 */ });
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `node --test test/api/cloture.test.js`
Expected: FAIL.

- [ ] **Step 3: Implémenter `src/routes/cloture.js`**

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `node --test test/api/cloture.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: route de clôture d'année scolaire"
```

---

### Task 11: Socle du front et page d'accueil

**Files:**
- Create: `public/index.html`, `public/commun.css`, `public/js/api.js`, `public/js/commun.js`
- Modify: `src/application.js` (service des fichiers statiques)
- Test: `test/api/pages.test.js`

**Interfaces:**
- Consumes: `GET /api/parametres`, `GET /api/synthese` (Tâches 7 et 9).
- Produces:
  - `public/js/api.js` : `appel(methode, chemin, corps)` et `envoyerFormulaire(methode, chemin, formData)`, qui lèvent une `Error` portant `message` et `details` venus de l'API.
  - `public/js/commun.js` : `enEuros(centimes)`, `enCentimes(saisie)` (mêmes règles que le domaine), `afficherNavigation(pageActive)`, `afficherErreur(message)` via `mg-message`, `rediriger Vers Amorcage SiBaseVierge()`.

- [ ] **Step 1: Écrire le test qui échoue**

```js
test('GET / sert la page d’accueil', () => { /* 200, text/html, contient <html lang="fr"> */ });
test('la page d’accueil charge mg-components et styles dans le bon ordre', () => {
  // styles.css apparaît après mg-components.css dans le source
});
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `node --test test/api/pages.test.js`
Expected: FAIL.

- [ ] **Step 3: Implémenter le socle front et enregistrer `@fastify/static` sur `public/`**

Chaque page charge dans cet ordre : `mg-components.css`, `styles.css`, puis `<script type="module" src=".../mg-components.esm.js">`. La navigation commune (`mg-app-header` ou une barre simple) rappelle l'année courante. `commun.css` ne contient que de la mise en page, avec des tokens `--mg-b-*`.

L'accueil affiche trois `mg-card` ou `mg-button` vers *Saisir une dépense*, *Vue d'ensemble*, *Administration*, et un bandeau avec l'année courante et le total restant lu depuis `/api/synthese`.

- [ ] **Step 4: Lancer le test, puis vérifier à l'œil**

Run: `node --test test/api/pages.test.js` → PASS.
Puis `npm start` et ouvrir `http://localhost:3000` : la page s'affiche aux couleurs MGDIS, police Open Sans, aucune erreur dans la console du navigateur.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: socle du front MGDIS et page d'accueil"
```

---

### Task 12: Écrans d'amorçage et d'administration

**Files:**
- Create: `public/amorcage.html`, `public/js/amorcage.js`, `public/administration.html`, `public/js/administration.js`
- Test: `test/api/pages.test.js` (compléter)

**Interfaces:**
- Consumes: `api.js` / `commun.js` (Tâche 11), routes professeurs, dotations, paramètres (Tâches 6 et 7).
- Produces: rien pour les autres tâches.

- [ ] **Step 1: Écrire le test qui échoue**

```js
test('GET /amorcage.html et /administration.html sont servies', () => { /* 200 chacune */ });
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `node --test test/api/pages.test.js`
Expected: FAIL.

- [ ] **Step 3: Implémenter les deux écrans**

**Amorçage** : si `GET /api/parametres` rend `anneeScolaireCourante` à `null`, l'accueil redirige ici. Un `mg-form` avec un `mg-input-text` pré-rempli par l'année déduite de la date du jour (bascule au 1er août), puis `PUT /api/parametres` et redirection vers l'administration.

**Administration** : trois sections (`<h2>`). *Professeurs* : `mg-table` listant nom, prénom, état, avec `mg-button` d'activation/désactivation et un `mg-form` d'ajout. *Dotations* : sélecteur d'année (`mg-input-select`), une ligne par professeur actif avec `mg-input-numeric` pour le montant, l'état du report en lecture, et un `mg-input-text` de motif exigé dès que le montant change. *Nouvelle année scolaire* : un `mg-button` vers `cloture.html`.

- [ ] **Step 4: Lancer le test, puis vérifier à l'œil**

Run: `node --test test/api/pages.test.js` → PASS.
Puis, base vierge : l'accueil mène à l'amorçage, on crée l'année, trois professeurs et leurs dotations ; on recharge, tout est là.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: écrans d'amorçage et d'administration"
```

---

### Task 13: Écran de saisie d'une dépense

**Files:**
- Create: `public/saisie.html`, `public/js/saisie.js`
- Test: `test/api/pages.test.js` (compléter)

**Interfaces:**
- Consumes: `api.js` / `commun.js` (Tâche 11), `GET /api/annees`, `GET /api/professeurs?actifs=true`, `GET /api/synthese`, `POST /api/depenses`.

- [ ] **Step 1: Écrire le test qui échoue**

```js
test('GET /saisie.html est servie', () => { /* 200 */ });
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `node --test test/api/pages.test.js`
Expected: FAIL.

- [ ] **Step 3: Implémenter l'écran de saisie**

Disposition de la spec : `mg-input-select` d'année (pré-rempli sur l'année courante), `mg-input-select` de professeur, encart de solde, puis `mg-input-date`, `mg-input-text` (libellé), `mg-input-numeric` (montant), `mg-input-file` (justificatif), dans un `mg-form` écouté sur `form-submit`.

L'encart de solde apparaît dès qu'un professeur est choisi et se recharge à chaque changement d'année ou de professeur : dotation (avec la part reportée quand elle n'est pas nulle), déjà dépensé, restant. Sans dotation sur l'année : l'encart l'indique et renvoie vers l'administration, sans empêcher la saisie. Montant supérieur au restant : un `mg-message` d'avertissement, bouton de validation toujours actif. Après succès : `mg-message` de confirmation avec le nouveau solde, champs libellé / montant / fichier vidés, année et professeur conservés.

- [ ] **Step 4: Lancer le test, puis vérifier à l'œil**

Run: `node --test test/api/pages.test.js` → PASS.
Puis saisir une dépense avec un PDF, vérifier que le solde affiché diminue d'autant et que le fichier est bien dans `documents/<annee>/`.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: écran de saisie d'une dépense"
```

---

### Task 14: Écran de vue d'ensemble

**Files:**
- Create: `public/vue-ensemble.html`, `public/js/vue-ensemble.js`
- Test: `test/api/pages.test.js` (compléter)

**Interfaces:**
- Consumes: `GET /api/synthese?annee=`, `GET /api/annees`, `PUT`/`DELETE /api/depenses/:id`, `GET /api/depenses/:id/document`.

- [ ] **Step 1: Écrire le test qui échoue**

```js
test('GET /vue-ensemble.html est servie', () => { /* 200 */ });
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `node --test test/api/pages.test.js`
Expected: FAIL.

- [ ] **Step 3: Implémenter la vue d'ensemble**

`mg-input-select` d'année, `mg-table` des professeurs (dotation, dépensé, restant) et ligne de totaux. Restant négatif en couleur d'alerte du design system. Chaque professeur se déplie (`mg-details`) sur le détail de ses dépenses : date, libellé, montant, lien de téléchargement ou mention « aucun justificatif », et deux `mg-button` *modifier* et *supprimer*.

*Modifier* ouvre un `mg-modal` reprenant les champs de la saisie, année d'imputation comprise. *Supprimer* ouvre un `mg-modal` de confirmation rappelant le libellé et le montant. Après une modification ou une suppression sur une année autre que la courante, un `mg-message` signale que les dotations des années suivantes ont pu changer. Un bandeau apparaît dès que l'année affichée n'est pas l'année courante.

- [ ] **Step 4: Lancer le test, puis vérifier à l'œil**

Run: `node --test test/api/pages.test.js` → PASS.
Puis : corriger le montant d'une dépense et vérifier que le restant du professeur et le total suivent ; supprimer une dépense et vérifier que son fichier se retrouve dans `documents/<annee>/supprimes/`.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: écran de vue d'ensemble"
```

---

### Task 15: Écran de clôture d'année

**Files:**
- Create: `public/cloture.html`, `public/js/cloture.js`
- Test: `test/api/pages.test.js` (compléter)

**Interfaces:**
- Consumes: `GET /api/annees/cloture?annee=`, `POST /api/annees/cloture` (Tâche 10).

- [ ] **Step 1: Écrire le test qui échoue**

```js
test('GET /cloture.html est servie', () => { /* 200 */ });
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `node --test test/api/pages.test.js`
Expected: FAIL.

- [ ] **Step 3: Implémenter l'écran de clôture**

`mg-table` d'une ligne par professeur actif : restant de l'année source, `mg-input-numeric` de nouvelle dotation pré-rempli, `mg-input-checkbox` « reporter le restant ». Sous le tableau, la dotation totale résultante se met à jour en direct à chaque changement. `mg-modal` de confirmation rappelant l'année cible et le nombre de professeurs avant l'envoi. En cas de 409, un `mg-message` explique que l'année cible a déjà des dotations.

- [ ] **Step 4: Lancer le test, puis vérifier à l'œil**

Run: `node --test test/api/pages.test.js` → PASS.
Puis : clôturer vers l'année suivante avec un report coché et un décoché, puis vérifier dans la vue d'ensemble que la dotation reportée vaut bien le restant de l'année précédente.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: écran de clôture d'année scolaire"
```

---

### Task 16: Sauvegarde, restitution et README

**Files:**
- Create: `scripts/sauvegarde.js`, `scripts/restitution.js`, `README.md`
- Modify: `package.json` (scripts `sauvegarde` et `restitution`)
- Test: `test/sauvegarde.test.js`

**Interfaces:**
- Consumes: configuration d'environnement (Tâche 1), dépôts pour les assertions (Tâche 5).
- Produces: `npm run sauvegarde` et `npm run restitution <archive>`.

- [ ] **Step 1: Écrire le test qui échoue**

```js
test('une sauvegarde se restitue à l’identique', async () => {
  // base de test peuplée + un fichier dans documents/ → sauvegarde → vider base et dossier
  // → restitution → professeurs, dotations, dépenses et fichier retrouvés à l'identique
});
test('la restitution refuse une archive inexistante avec un message clair', () => {});
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `node --test test/sauvegarde.test.js`
Expected: FAIL.

- [ ] **Step 3: Implémenter les deux scripts et le README**

`sauvegarde.js` exécute `mongodump` **dans le conteneur** (`docker compose exec -T mongo mongodump --archive --db=<base>`) puisque les outils Mongo ne sont pas installés sur le poste, récupère le flux dans `SAUVEGARDE_DIR/<horodatage>/base.archive`, et copie `documents/` à côté. `restitution.js` fait l'inverse avec `mongorestore --archive --drop`. Les deux refusent de tourner si Docker ne répond pas, avec un message explicite.

`README.md` : prérequis, démarrage (`docker compose up -d`, `npm install`, `npm start`), où sont les documents, comment sauvegarder, comment restituer, et quoi faire si la page dit que la base est injoignable.

- [ ] **Step 4: Lancer la suite complète**

Run: `npm test`
Expected: PASS sur tous les fichiers.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: scripts de sauvegarde et de restitution, README"
```
