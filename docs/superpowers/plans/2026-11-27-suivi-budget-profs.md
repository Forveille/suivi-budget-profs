# Suivi des dotations des professeurs — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construire un site local où le gestionnaire saisit les factures des professeurs avec justificatif et pilote les dotations, et où chaque professeur se connecte pour consulter, en lecture seule, son propre solde et ses propres dépenses.

**Architecture:** Serveur Fastify sur `127.0.0.1:3000` servant des pages HTML statiques et une API JSON, avec sessions en base. Trois couches : routes → domaine (fonctions pures : soldes, clôture, authentification) → dépôts MongoDB. Un **unique** hook d'autorisation sur `/api` porte toute la règle de droits. Les soldes et les reports ne sont jamais stockés, toujours recalculés. Les justificatifs sont des fichiers sur disque référencés en base. Front en JavaScript natif habillé par le design system MGDIS, sans build.

**Tech Stack:** Node 22, Fastify 5, `@fastify/static`, `@fastify/multipart`, `@fastify/cookie`, driver `mongodb` officiel, MongoDB 7 en conteneur Docker, `scrypt` de `node:crypto` pour les mots de passe, `node:test` pour les tests, `@mgdis/mg-components` 6.33.0 et `@mgdis/styles` 2.25.0 depuis jsdelivr.

**Spec:** `docs/superpowers/specs/2026-11-27-suivi-budget-profs-design.md`

## Global Constraints

- Racine du projet : `C:\Users\forveille-l\datas\suivi-budget-profs`. Dépôt git déjà initialisé, branche `construction`.
- Toute l'interface et tous les messages d'erreur sont en français. Noms de variables, de fonctions, de fichiers et de collections en français.
- Les montants sont manipulés et stockés **en centimes, en entiers**. Aucun flottant ne touche un montant.
- Le serveur n'écoute que sur `127.0.0.1`, port `3000`.
- Base MongoDB `suivi-budget-profs`, base de test `suivi-budget-profs-test`, URI par défaut `mongodb://127.0.0.1:27017`.
- **Deux rôles : `administrateur` et `professeur`.** Seul l'administrateur écrit. Un professeur n'accède qu'à `GET /api/moi`, `POST /api/moi/mot-de-passe`, `POST /api/deconnexion`, `GET /api/mon-espace` et `GET /api/mon-espace/depenses/:id/document` ; tout le reste de `/api` lui rend 403.
- **Les routes de l'espace professeur ne prennent jamais d'identifiant de professeur en paramètre** : le périmètre vient de la session.
- **L'autorisation est appliquée en un seul endroit**, un hook `onRequest` sur `/api`. Aucune route ne refait le contrôle dans son coin.
- Mots de passe : douze caractères minimum, hachés par `scrypt` avec un sel aléatoire de 16 octets par compte, comparaison en temps constant. Jamais journalisés, jamais renvoyés par l'API, jamais stockés en clair.
- Cookie de session `HttpOnly`, `SameSite=Lax`, signé ; `Secure` piloté par configuration.
- Message d'échec de connexion identique que l'identifiant existe ou non : « Identifiant ou mot de passe incorrect. »
- Front : aucun framework, aucun build, aucune valeur de couleur/espacement/typo en dur — uniquement les tokens `--mg-b-*`. Tout contrôle est un composant `mg-*`. Les formulaires utilisent `mg-form`, jamais `<form>`. Thème clair uniquement.
- CDN : `https://cdn.jsdelivr.net/npm/@mgdis/mg-components@6.33.0/...` et `@mgdis/styles@2.25.0/dist/styles.css`, la feuille de `styles` chargée **après** celle de `mg-components`.
- RGAA AA : `lang="fr"`, titres hiérarchisés, un label sur chaque champ.
- Les erreurs d'API renvoient `{ message, details }` avec un code HTTP juste.
- Aucun fichier de justificatif n'est jamais détruit : il est déplacé vers `documents/<annee>/supprimes/`.
- Tests lancés par `npm test` (`node --test`).

## Review Focus

Cas que la spec implique sans les décrire, et qui mordraient à l'usage. Chaque ligne a son test rattaché à la tâche propriétaire.

1. **Un professeur atteint les données d'un autre** — appel direct à une route d'administration, `?professeurId=` ajouté à la main sur son espace, téléchargement du justificatif d'un collègue par son identifiant de dépense. Chacun doit rendre 403 ou 404, jamais la donnée. *(Tâches 7 et 13)*
2. **Session invalide en cours de route** — cookie expiré, cookie forgé, session d'un compte désactivé ou supprimé entre-temps : 401 et retour à la connexion, jamais un 500 ni un accès. *(Tâche 7)*
3. **Montant saisi au format français** — « 1 234,56 », « 48,90 », espace insécable, virgule → 123456 et 4890 centimes ; « 0 », « -5 » et « abc » refusés avec un message clair. *(Tâche 1)*
4. **MongoDB arrêté** (Docker Desktop éteint) — le serveur démarre quand même et les pages expliquent quoi lancer, sans trace d'erreur. *(Tâche 7)*
5. **Fichier refusé ou au nom exotique** — extension non autorisée, plus de 10 Mo, « Facture Été 2026 (copie).pdf », « ../../etc/passwd » : 400 lisible sans fichier partiel laissé sur disque, ou écriture sous un nom sûr avec restitution du nom d'origine accentué. *(Tâches 4 et 11)*

---

### Task 1: Socle du projet et domaine des montants et des années

**Files:**
- Create: `package.json`, `docker-compose.yml`, `.env.example`, `.gitignore`, `src/erreurs.js`, `src/domaine/montants.js`, `src/domaine/annees.js`
- Test: `test/domaine/montants.test.js`, `test/domaine/annees.test.js`

**Interfaces:**
- Consumes: rien.
- Produces:
  - `src/erreurs.js` : `class ErreurApplicative extends Error` avec `statut: number` et `details: object`; fabriques `erreurValidation(message, details = {})` → 400, `erreurAuthentification(message)` → 401, `erreurInterdit(message)` → 403, `erreurIntrouvable(message, details = {})` → 404, `erreurConflit(message, details = {})` → 409.
  - `src/domaine/montants.js` : `enCentimes(saisie: string|number): number`, `enEuros(centimes: number): string`.
  - `src/domaine/annees.js` : `anneeScolairePour(date: Date): string`, `anneePrecedente(annee: string): string`, `anneeSuivante(annee: string): string`, `estAnneeValide(valeur: unknown): boolean`.

- [ ] **Step 1: Créer les fichiers de configuration**

`package.json` : `"type": "module"`, scripts `test` (`node --test`), `start` (`node src/serveur.js`), dépendances `fastify`, `@fastify/static`, `@fastify/multipart`, `@fastify/cookie`, `mongodb`, `dotenv`. `.gitignore` : `node_modules/`, `documents/`, `.env`, `sauvegardes/`, `.superpowers/`. `.env.example` : `MONGO_URI`, `MONGO_BASE`, `PORT=3000`, `DOCUMENTS_DIR=./documents`, `SAUVEGARDE_DIR=../sauvegardes-suivi-budget`, `SECRET_COOKIE`, `COOKIE_SECURE=false`.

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

Run: `npm test` — Expected: FAIL, modules introuvables.

- [ ] **Step 4: Implémenter les trois modules**

`enCentimes` normalise espaces (ordinaires et insécables) et virgule avant de parser, puis refuse tout ce qui n'est pas un entier strictement positif de centimes, au plus deux décimales. `enEuros` formate depuis l'entier, sans passer par un flottant, et garde le signe.

- [ ] **Step 5: Lancer les tests pour vérifier qu'ils passent**

Run: `npm test` — Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "feat: socle du projet, domaine des montants et des années"
```

---

### Task 2: Calcul des soldes et des reports

**Files:**
- Create: `src/domaine/soldes.js`
- Test: `test/domaine/soldes.test.js`

**Interfaces:**
- Consumes: rien (fonctions pures).
- Produces: `calculerSoldes(dotations, depenses): Record<string, Solde>` où `dotations` est le tableau des dotations **d'un seul professeur** (`{ anneeScolaire, montantInitial, reportActif }`), `depenses` celui de ses dépenses (`{ anneeScolaire, montant }`), et `Solde` vaut `{ anneeScolaire, montantInitial, report, dotation, depense, restant }` en centimes. Également `restantPour(dotations, depenses, annee): number`.

- [ ] **Step 1: Écrire les tests qui échouent**

```js
test('restant = dotation - dépenses, sans report', () => { /* 50000 − (30000 + 4890) = 15110 */ });
test('un report actif prend le restant réel de l’année précédente', () => { /* 2025-2026 restant 4230 ; 2026-2027 montantInitial 50000 reportActif true → dotation 54230 */ });
test('un report inactif ignore le restant de l’année précédente', () => { /* dotation 50000, report 0 */ });
test('les reports s’enchaînent sur trois années', () => {});
test('un restant négatif se reporte et ampute la dotation suivante', () => { /* -1200 reporté → 50000 - 1200 = 48800 */ });
test('reportActif sans dotation l’année précédente donne un report nul', () => {});
test('une année sans dotation mais avec des dépenses donne une dotation nulle et un restant négatif', () => {});
test('calculerSoldes rend une entrée par année connue de l’une ou l’autre liste', () => {});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `node --test test/domaine/soldes.test.js` — Expected: FAIL.

- [ ] **Step 3: Implémenter `calculerSoldes` et `restantPour`**

Résolution récursive du report avec mémoïsation par année, en remontant tant que `reportActif` est vrai et qu'une dotation existe sur l'année précédente. Garde à 50 années contre une chaîne anormale.

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `node --test test/domaine/soldes.test.js` — Expected: PASS.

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
- Consumes: `calculerSoldes` (T2), `anneeSuivante` / `estAnneeValide` (T1), erreurs (T1).
- Produces: `preparerCloture({ anneeSource, professeurs, dotationsParProfesseur, depensesParProfesseur }): { anneeSource, anneeCible, lignes }` avec `lignes = [{ professeurId, nom, prenom, restant, montantPropose }]` ; `construireDotations({ anneeCible, choix, dotationsExistantes }): Array<Dotation>` avec `choix = [{ professeurId, montantInitial, reportActif }]`.

- [ ] **Step 1: Écrire les tests qui échouent**

```js
test('preparerCloture ne propose que les professeurs actifs', () => {});
test('preparerCloture pré-remplit le montant avec le montantInitial de l’année source', () => {});
test('preparerCloture expose le restant réel de chaque professeur', () => {});
test('construireDotations rend une dotation par choix sur l’année cible', () => { /* anneeScolaire, montantInitial, reportActif, modifications: [], creeLe */ });
test('construireDotations refuse une année cible qui a déjà des dotations', () => { /* 409 */ });
test('construireDotations refuse un montant négatif ou non entier', () => { /* 400 */ });
test('construireDotations accepte un montant nul', () => {});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `node --test test/domaine/cloture.test.js` — Expected: FAIL.

- [ ] **Step 3: Implémenter `src/domaine/cloture.js`**

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `node --test test/domaine/cloture.test.js` — Expected: PASS.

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
- Consumes: `erreurValidation` (T1).
- Produces: `assainirNomFichier(nom: string): string`, `verifierFichier({ nomOrigine, typeMime, taille }): void` (lève 400 si refusé), `cheminDocument(anneeScolaire, idDepense, nomOrigine): string`, `cheminRebut(anneeScolaire, nomOrigine, horodatage: Date): string`, constantes `TAILLE_MAX_OCTETS = 10 * 1024 * 1024` et `EXTENSIONS_AUTORISEES`.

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
test('verifierFichier refuse une extension non autorisée', () => { /* .exe → 400 */ });
test('verifierFichier refuse au-delà de 10 Mo', () => { /* 400, message citant la taille */ });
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

Run: `node --test test/domaine/fichiers.test.js` — Expected: FAIL.

- [ ] **Step 3: Implémenter `src/domaine/fichiers.js`**

Translittération par `normalize('NFD')` puis suppression des diacritiques. Les chemins rendus sont relatifs, en `/`, et ne contiennent jamais `..`.

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `node --test test/domaine/fichiers.test.js` — Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: assainissement des noms et chemins de justificatifs"
```

---

### Task 5: Domaine de l'authentification

**Files:**
- Create: `src/domaine/authentification.js`
- Test: `test/domaine/authentification.test.js`

**Interfaces:**
- Consumes: erreurs (T1).
- Produces:
  - `hacherMotDePasse(motDePasse: string): Promise<{ motDePasseHache: string, sel: string }>`
  - `verifierMotDePasse(motDePasse: string, motDePasseHache: string, sel: string): Promise<boolean>`
  - `verifierForceMotDePasse(motDePasse: string): void` (lève 400 sous 12 caractères)
  - `identifiantPropose(prenom: string, nom: string): string`
  - `normaliserIdentifiant(identifiant: string): string`
  - `evaluerBlocage({ echecsConsecutifs, bloqueJusqua }, maintenant: Date): { bloque: boolean, bloqueJusqua: Date | null }`
  - `apresEchec({ echecsConsecutifs }, maintenant: Date): { echecsConsecutifs, bloqueJusqua }`
  - Constantes `ECHECS_AVANT_BLOCAGE = 5`, `DUREE_BLOCAGE_MINUTES = 15`, `LONGUEUR_MINIMALE_MOT_DE_PASSE = 12`.

- [ ] **Step 1: Écrire les tests qui échouent**

```js
test('un mot de passe haché se vérifie, un autre non', async () => {});
test('deux comptes au même mot de passe ont des sels et des hachages différents', async () => {});
test('verifierMotDePasse rend false sans lever sur un hachage corrompu', async () => {});
test('verifierForceMotDePasse refuse sous douze caractères', () => { /* 400 */ });
test('identifiantPropose translittère et met en minuscules', () => {
  assert.equal(identifiantPropose('Claire', 'Martin'), 'claire.martin');
  assert.equal(identifiantPropose('Ahmed', 'Benali Éric'), 'ahmed.benali-eric');
});
test('normaliserIdentifiant est insensible à la casse et aux espaces de bord', () => {});
test('apresEchec bloque quinze minutes au cinquième échec consécutif', () => {});
test('evaluerBlocage rend bloque false une fois le délai passé', () => {});
test('le hachage ne contient jamais le mot de passe en clair', async () => {});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `node --test test/domaine/authentification.test.js` — Expected: FAIL.

- [ ] **Step 3: Implémenter `src/domaine/authentification.js`**

`scrypt` de `node:crypto` en version promise, sel de 16 octets, comparaison par `timingSafeEqual` sur des tampons de même longueur.

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `node --test test/domaine/authentification.test.js` — Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: domaine de l'authentification (hachage, force, blocage)"
```

---

### Task 6: Connexion MongoDB et dépôts

**Files:**
- Create: `src/base.js`, `src/depots/professeurs.js`, `src/depots/comptes.js`, `src/depots/sessions.js`, `src/depots/dotations.js`, `src/depots/depenses.js`, `src/depots/parametres.js`, `test/aide/base-test.js`
- Test: `test/depots/depots.test.js`

**Interfaces:**
- Consumes: erreurs (T1).
- Produces:
  - `src/base.js` : `connecter({ uri, nomBase }): Promise<Db>`, `creerIndex(db): Promise<void>`, `fermer(): Promise<void>`.
  - `professeurs` : `lister({ actifsSeulement })`, `parId(id)`, `creer({ nom, prenom })`, `modifier(id, champs)`.
  - `comptes` : `parIdentifiant(identifiant)`, `parId(id)`, `parProfesseurId(professeurId)`, `creer(compte)`, `modifier(id, champs)`, `existeAdministrateur(): Promise<boolean>`.
  - `sessions` : `creer({ compteId, role, professeurId, dureeHeures })`, `parId(id)`, `supprimer(id)`, `supprimerParCompte(compteId)`.
  - `dotations` : `listerParAnnee(annee)`, `listerParProfesseur(professeurId)`, `parProfesseurEtAnnee(professeurId, annee)`, `enregistrer(dotation)`, `modifier(professeurId, annee, champs, motif)`, `insererPlusieurs(dotations)`, `anneesConnues()`.
  - `depenses` : `lister({ annee, professeurId })`, `parId(id)`, `creer(depense)`, `modifier(id, champs)`, `supprimer(id)`, `listerParProfesseur(professeurId)`.
  - `parametres` : `lire()`, `ecrire({ anneeScolaireCourante })`.
  - `test/aide/base-test.js` : `avantChaque(): Promise<Db>` (connexion sur `suivi-budget-profs-test`, collections vidées, index créés) et `apresTout(): Promise<void>`.

- [ ] **Step 1: Écrire les tests qui échouent**

Un bloc par dépôt : création puis relecture d'un professeur ; `lister({ actifsSeulement: true })` exclut un inactif ; `comptes.parIdentifiant` trouve quel que soit la casse ; deux comptes au même identifiant lèvent une erreur de clé dupliquée ; `existeAdministrateur` rend false sur base vierge puis true ; `sessions.creer` pose `expireLe` dans le futur et `parId` rend `null` pour un identifiant inconnu ; `dotations.modifier` empile une entrée dans `modifications` avec motif, ancienne et nouvelle valeur ; `dotations.enregistrer` deux fois le même couple lève une erreur de clé dupliquée ; `anneesConnues` rend les années triées sans doublon ; `parametres.lire()` rend `null` sur base vierge.

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `docker compose up -d && node --test test/depots/depots.test.js` — Expected: FAIL.

- [ ] **Step 3: Implémenter `src/base.js` et les six dépôts**

`creerIndex` pose : unique sur `comptes.identifiant`, sur `comptes.professeurId`, unique sur `dotations(professeurId, anneeScolaire)`, sur `depenses(anneeScolaire, professeurId)`, et un index TTL sur `sessions.expireLe`. Les dépôts rendent des objets simples avec `_id` en chaîne, et ne portent aucune règle métier.

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `node --test test/depots/depots.test.js` — Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: connexion MongoDB, index et dépôts"
```

---

### Task 7: Serveur, sessions, autorisation, connexion et amorçage

**Files:**
- Create: `src/serveur.js`, `src/application.js`, `src/autorisation.js`, `src/routes/authentification.js`, `src/routes/amorcage.js`, `test/aide/application-test.js`
- Test: `test/api/authentification.test.js`, `test/api/autorisation.test.js`, `test/api/amorcage.test.js`, `test/api/sante.test.js`

**Interfaces:**
- Consumes: dépôts (T6), domaine de l'authentification (T5), erreurs (T1), `anneeScolairePour` / `estAnneeValide` (T1).
- Produces:
  - `construireApplication({ db }): FastifyInstance` dans `src/application.js`, utilisé par tous les tests d'API via `app.inject`.
  - `src/autorisation.js` : hook `onRequest` unique, et la table `ROUTES_PROFESSEUR` qui énumère les seules routes ouvertes au rôle `professeur`. Attache `requete.session = { compteId, role, professeurId }`.
  - Routes : `POST /api/connexion` `{ identifiant, motDePasse }`, `POST /api/deconnexion`, `GET /api/moi` → `{ identifiant, role, professeurId, nomAffiche, doitChangerMotDePasse }`, `POST /api/moi/mot-de-passe` `{ motDePasseActuel, nouveauMotDePasse }`, `GET /api/amorcage` → `{ necessaire: boolean }`, `POST /api/amorcage` `{ anneeScolaire, identifiant, motDePasse }`, `GET /api/sante` → `{ baseConnectee }`.
  - `test/aide/application-test.js` : `creerAdministrateur(db)`, `creerProfesseurAvecCompte(db, { nom, prenom })`, `connexion(app, identifiant, motDePasse): Promise<string>` rendant le cookie de session.

- [ ] **Step 1: Écrire les tests qui échouent**

```js
// test/api/amorcage.test.js
test('GET /api/amorcage rend necessaire true sur base vierge', () => {});
test('POST /api/amorcage crée l’année courante et le compte administrateur', () => {});
test('POST /api/amorcage refuse un mot de passe de moins de douze caractères', () => { /* 400 */ });
test('POST /api/amorcage est refusé une fois un administrateur existant', () => { /* 409 */ });
test('avant amorçage, les routes protégées rendent 401 et non 500', () => {});

// test/api/authentification.test.js
test('POST /api/connexion pose un cookie HttpOnly et SameSite=Lax', () => {});
test('POST /api/connexion rend le même message pour identifiant inconnu et mot de passe faux', () => {
  // Expected: deux réponses 401 au corps identique
});
test('cinq échecs consécutifs bloquent le compte quinze minutes', () => { /* le 6e essai, même avec le bon mot de passe, rend 401 */ });
test('une connexion réussie remet les échecs à zéro et horodate derniereConnexion', () => {});
test('POST /api/moi/mot-de-passe change le mot de passe et lève doitChangerMotDePasse', () => {});
test('POST /api/moi/mot-de-passe refuse un mot de passe actuel faux', () => { /* 401 */ });
test('aucune réponse de l’API ne contient motDePasseHache ni sel', () => {});
test('POST /api/deconnexion invalide la session', () => { /* appel suivant → 401 */ });

// test/api/autorisation.test.js — Review Focus 1 et 2
test('sans cookie, toute route /api protégée rend 401', () => {});
test('un cookie forgé ou expiré rend 401, jamais 500', () => {});
test('une session dont le compte a été désactivé rend 401', () => {});
test('un professeur reçoit 403 sur chaque route d’administration', () => {
  // balayer POST /api/professeurs, PUT /api/dotations/:id, POST /api/depenses,
  // GET /api/synthese, POST /api/annees/cloture, PUT /api/parametres
});
test('un administrateur n’a pas accès aux routes d’espace professeur', () => { /* 403 */ });
test('la table des routes ouvertes au professeur est exhaustive', () => {
  // toute route /api non listée dans ROUTES_PROFESSEUR est refusée au rôle professeur
});

// test/api/sante.test.js — Review Focus 4
test('GET /api/sante rend baseConnectee false quand la base est absente', () => {});
test('toute route API rend 503 et un message citant « docker compose up -d » quand la base est absente', () => {});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `node --test test/api/` — Expected: FAIL.

- [ ] **Step 3: Implémenter le serveur, l'autorisation et les routes**

`construireApplication` accepte `db` à `null` : un hook rend alors 503 sur `/api/*` sauf `/api/sante`. Le hook d'autorisation s'exécute ensuite : il lit le cookie signé, charge la session, vérifie l'expiration et que le compte est toujours actif, puis applique `ROUTES_PROFESSEUR`. Tant que `doitChangerMotDePasse` est vrai, seules `GET /api/moi`, `POST /api/moi/mot-de-passe` et `POST /api/deconnexion` répondent. Un `setErrorHandler` traduit `ErreurApplicative` en `{ message, details }` et toute autre erreur en 500 générique journalisé sans corps de requête. `src/serveur.js` démarre même si la connexion échoue, et réessaie.

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `node --test test/api/` — Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: serveur, sessions, autorisation, connexion et amorçage"
```

---

### Task 8: Routes professeurs et comptes

**Files:**
- Create: `src/routes/professeurs.js`
- Modify: `src/application.js`
- Test: `test/api/professeurs.test.js`

**Interfaces:**
- Consumes: dépôts (T6), domaine de l'authentification (T5), autorisation (T7).
- Produces: `GET|POST /api/professeurs`, `PUT /api/professeurs/:id`, `POST /api/professeurs/:id/compte` → `{ identifiant, motDePasseInitial }`, `POST /api/professeurs/:id/compte/mot-de-passe` → `{ motDePasseInitial }`.

- [ ] **Step 1: Écrire les tests qui échouent**

```js
test('POST /api/professeurs crée un professeur', () => { /* 201 */ });
test('POST /api/professeurs refuse un nom vide', () => { /* 400, details.champ === 'nom' */ });
test('GET /api/professeurs?actifs=true exclut les désactivés', () => {});
test('GET /api/professeurs indique pour chacun s’il a un compte', () => {});
test('PUT /api/professeurs/:id sur un identifiant inconnu rend 404', () => {});
test('POST /api/professeurs/:id/compte crée le compte et rend le mot de passe initial une seule fois', () => {
  // le mot de passe n'apparaît que dans cette réponse ; un GET ultérieur ne le redonne pas
});
test('le compte créé a doitChangerMotDePasse à vrai et le rôle professeur', () => {});
test('POST /api/professeurs/:id/compte refuse un identifiant déjà pris', () => { /* 409 */ });
test('POST .../compte/mot-de-passe réinitialise et force le changement', () => {});
test('désactiver un professeur désactive son compte et invalide ses sessions', () => {
  // une requête avec son cookie rend ensuite 401
});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `node --test test/api/professeurs.test.js` — Expected: FAIL.

- [ ] **Step 3: Implémenter `src/routes/professeurs.js`**

Le mot de passe initial est tiré au hasard (au moins douze caractères lisibles) et n'est jamais persisté en clair.

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `node --test test/api/professeurs.test.js` — Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: routes professeurs et gestion des comptes"
```

---

### Task 9: Routes dotations, paramètres et années

**Files:**
- Create: `src/routes/dotations.js`, `src/routes/parametres.js`, `src/routes/annees.js`
- Modify: `src/application.js`
- Test: `test/api/dotations.test.js`, `test/api/parametres.test.js`

**Interfaces:**
- Consumes: dépôts (T6), `estAnneeValide` (T1), autorisation (T7).
- Produces: `GET /api/dotations?annee=`, `PUT /api/dotations/:professeurId?annee=` (corps `{ montantInitial, reportActif, motif }`), `GET /api/annees` → `{ annees, anneeCourante }`, `GET|PUT /api/parametres`.

- [ ] **Step 1: Écrire les tests qui échouent**

```js
test('PUT /api/dotations/:id crée la dotation si elle n’existe pas', () => {});
test('PUT /api/dotations/:id modifie le montant et trace le motif', () => {});
test('PUT /api/dotations/:id refuse un montant négatif', () => { /* 400 */ });
test('PUT /api/dotations/:id refuse une année mal formée', () => { /* 400 avec details */ });
test('GET /api/annees rend les années des dotations plus l’année courante, triées', () => {});
test('PUT /api/parametres fixe l’année courante et GET la relit', () => {});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `node --test test/api/dotations.test.js test/api/parametres.test.js` — Expected: FAIL.

- [ ] **Step 3: Implémenter les trois fichiers de routes**

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `node --test test/api/dotations.test.js test/api/parametres.test.js` — Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: routes dotations, paramètres et années"
```

---

### Task 10: Stockage des justificatifs et routes dépenses

**Files:**
- Create: `src/stockage.js`, `src/routes/depenses.js`
- Modify: `src/application.js`
- Test: `test/stockage.test.js`, `test/api/depenses.test.js`

**Interfaces:**
- Consumes: `cheminDocument` / `cheminRebut` / `verifierFichier` / `TAILLE_MAX_OCTETS` (T4), dépôt `depenses` (T6), `enCentimes` (T1), autorisation (T7).
- Produces:
  - `src/stockage.js` : `enregistrerDocument({ tampon, nomOrigine, typeMime, anneeScolaire, idDepense }): Promise<Document>` avec `Document = { nomOrigine, cheminRelatif, taille, typeMime }` ; `mettreAuRebut(cheminRelatif)` ; `deplacerVersAnnee(cheminRelatif, nouvelleAnnee): Promise<string>` ; `cheminAbsolu(cheminRelatif)` ; `servirDocument(reponse, document)` qui pose `Content-Disposition` et le flux.
  - Routes : `GET /api/depenses?annee=&professeurId=`, `POST /api/depenses` (multipart), `PUT /api/depenses/:id` (multipart), `DELETE /api/depenses/:id`, `GET /api/depenses/:id/document`.

- [ ] **Step 1: Écrire les tests qui échouent**

```js
// test/stockage.test.js
test('enregistrerDocument écrit sous le chemin attendu et rend ses métadonnées', () => {});
test('mettreAuRebut déplace le fichier sous supprimes sans jamais l’effacer', () => {});
test('deplacerVersAnnee déplace le fichier dans le dossier de la nouvelle année', () => {});

// test/api/depenses.test.js
test('POST /api/depenses crée la dépense avec son justificatif', () => { /* 201 */ });
test('POST /api/depenses accepte une dépense sans justificatif', () => { /* document === null */ });
test('POST /api/depenses impute sur l’année envoyée, pas sur la date de la facture', () => {
  // facture datée 2026-06-15, anneeScolaire '2026-2027' → dépense sur 2026-2027
});
test('POST /api/depenses accepte un professeur sans dotation sur l’année', () => { /* 201 */ });
test('POST /api/depenses refuse une extension non autorisée et ne laisse aucun fichier', () => { /* 400 — Review Focus 5 */ });
test('POST /api/depenses refuse un fichier de plus de 10 Mo', () => { /* 400 — Review Focus 5 */ });
test('POST /api/depenses refuse un libellé vide ou un montant nul', () => { /* 400 */ });
test('PUT /api/depenses/:id remplaçant le justificatif met l’ancien au rebut', () => {});
test('PUT /api/depenses/:id changeant l’année déplace le fichier', () => {});
test('DELETE /api/depenses/:id supprime la dépense et met son fichier au rebut', () => {});
test('GET /api/depenses/:id/document restitue le nom d’origine accentué', () => {
  // Content-Disposition en filename*=UTF-8'' — Review Focus 5
});
test('GET /api/depenses/:id/document sur une dépense sans justificatif rend 404', () => {});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `node --test test/stockage.test.js test/api/depenses.test.js` — Expected: FAIL.

- [ ] **Step 3: Implémenter `src/stockage.js` et `src/routes/depenses.js`**

Le fichier n'est écrit qu'après validation complète du reste de la dépense, pour qu'un rejet ne laisse rien derrière. `@fastify/multipart` configuré avec `limits.fileSize = TAILLE_MAX_OCTETS`, dépassement traduit en 400. Le téléchargement passe par l'identifiant de la dépense, jamais par un chemin issu de la requête.

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `node --test test/stockage.test.js test/api/depenses.test.js` — Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: stockage des justificatifs et routes dépenses"
```

---

### Task 11: Route de synthèse

**Files:**
- Create: `src/routes/synthese.js`
- Modify: `src/application.js`
- Test: `test/api/synthese.test.js`

**Interfaces:**
- Consumes: `calculerSoldes` (T2), dépôts (T6), autorisation (T7).
- Produces: `GET /api/synthese?annee=` → `{ anneeScolaire, lignes: [{ professeurId, nom, prenom, actif, montantInitial, report, dotation, depense, restant, depenses: [{ _id, date, libelle, montant, document }] }], totaux: { dotation, depense, restant } }`.

- [ ] **Step 1: Écrire les tests qui échouent**

```js
test('GET /api/synthese rend une ligne par professeur avec son détail de dépenses', () => {});
test('GET /api/synthese inclut un professeur désactivé qui porte des dépenses sur l’année', () => {});
test('GET /api/synthese exclut un professeur désactivé sans dotation ni dépense sur l’année', () => {});
test('GET /api/synthese fait apparaître le report dans la dotation', () => {});
test('GET /api/synthese totalise dotation, dépensé et restant', () => {});
test('GET /api/synthese sans annee utilise l’année courante', () => {});
test('GET /api/synthese?annee=toto rend 400 avec details', () => {});
test('GET /api/synthese sur une année inconnue rend des lignes vides et des totaux nuls', () => { /* pas 404 */ });
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `node --test test/api/synthese.test.js` — Expected: FAIL.

- [ ] **Step 3: Implémenter `src/routes/synthese.js`**

Charger en une fois professeurs, dotations et dépenses (le report exige les années antérieures), puis `calculerSoldes` par professeur. Dépenses triées par date croissante.

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `node --test test/api/synthese.test.js` — Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: route de synthèse pour la vue d'ensemble"
```

---

### Task 12: Route de clôture d'année

**Files:**
- Create: `src/routes/cloture.js`
- Modify: `src/application.js`
- Test: `test/api/cloture.test.js`

**Interfaces:**
- Consumes: `preparerCloture` / `construireDotations` (T3), dépôts (T6), autorisation (T7).
- Produces: `GET /api/annees/cloture?annee=` → la préparation ; `POST /api/annees/cloture` `{ anneeSource, anneeCible, choix }` → `{ anneeScolaireCourante, dotationsCreees }`.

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

Run: `node --test test/api/cloture.test.js` — Expected: FAIL.

- [ ] **Step 3: Implémenter `src/routes/cloture.js`**

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `node --test test/api/cloture.test.js` — Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: route de clôture d'année scolaire"
```

---

### Task 13: Route de l'espace professeur

**Files:**
- Create: `src/routes/mon-espace.js`
- Modify: `src/application.js`
- Test: `test/api/mon-espace.test.js`

**Interfaces:**
- Consumes: `calculerSoldes` (T2), dépôts (T6), `servirDocument` (T10), autorisation (T7).
- Produces: `GET /api/mon-espace?annee=` → `{ anneeScolaire, professeur: { nom, prenom }, montantInitial, report, dotation, depense, restant, annees: string[], depenses: [{ _id, date, libelle, montant, document: { nomOrigine } | null }] }` ; `GET /api/mon-espace/depenses/:id/document`.

- [ ] **Step 1: Écrire les tests qui échouent**

```js
test('GET /api/mon-espace rend le solde et les dépenses du professeur connecté', () => {});
test('GET /api/mon-espace ne rend aucune donnée d’un autre professeur', () => {
  // deux professeurs peuplés : la réponse de l'un ne contient ni le nom ni un montant de l'autre
});
test('GET /api/mon-espace ignore un ?professeurId= ajouté à la main', () => {
  // Review Focus 1 : la réponse reste celle du professeur connecté
});
test('GET /api/mon-espace?annee= donne accès aux années passées du professeur', () => {});
test('GET /api/mon-espace fait apparaître le report dans sa dotation', () => {});
test('GET /api/mon-espace/depenses/:id/document télécharge son justificatif', () => {});
test('GET /api/mon-espace/depenses/:id/document sur la dépense d’un collègue rend 404', () => {
  // Review Focus 1 : 404 et non 403, pour ne pas confirmer l'existence de la dépense
});
test('GET /api/mon-espace rend 403 pour un administrateur', () => {});
test('la réponse ne contient aucun total d’école ni aucune liste de professeurs', () => {});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `node --test test/api/mon-espace.test.js` — Expected: FAIL.

- [ ] **Step 3: Implémenter `src/routes/mon-espace.js`**

Le `professeurId` vient exclusivement de `requete.session`. Aucun paramètre de requête n'est lu hormis `annee`.

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `node --test test/api/mon-espace.test.js` — Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: route de l'espace professeur en lecture seule"
```

---

### Task 14: Socle du front, connexion et accueil

**Files:**
- Create: `public/connexion.html`, `public/mot-de-passe.html`, `public/index.html`, `public/commun.css`, `public/js/api.js`, `public/js/commun.js`, `public/js/connexion.js`, `public/js/mot-de-passe.js`
- Modify: `src/application.js` (service des fichiers statiques)
- Test: `test/api/pages.test.js`

**Interfaces:**
- Consumes: `GET /api/amorcage`, `POST /api/connexion`, `GET /api/moi`, `POST /api/moi/mot-de-passe`, `GET /api/synthese`.
- Produces:
  - `public/js/api.js` : `appel(methode, chemin, corps)` et `envoyerFormulaire(methode, chemin, formData)`, qui lèvent une `Error` portant `message` et `details`, et redirigent vers `connexion.html` sur 401.
  - `public/js/commun.js` : `enEuros(centimes)`, `enCentimes(saisie)`, `afficherNavigation(pageActive, moi)`, `afficherErreur(message)` via `mg-message`, `exigerRole(role): Promise<Moi>` qui redirige selon l'état (amorçage nécessaire, non connecté, changement de mot de passe imposé, mauvais rôle).

- [ ] **Step 1: Écrire les tests qui échouent**

```js
test('GET / sert la page d’accueil', () => { /* 200, text/html, <html lang="fr"> */ });
test('chaque page charge styles.css après mg-components.css', () => {
  // balayer tous les fichiers de public/*.html
});
test('aucune page ne contient de couleur en dur', () => {
  // aucun #rrggbb ni rgb() dans public/*.html et public/commun.css
});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `node --test test/api/pages.test.js` — Expected: FAIL.

- [ ] **Step 3: Implémenter le socle front, la connexion et l'accueil**

Ordre de chargement sur chaque page : `mg-components.css`, `styles.css`, puis `<script type="module" src=".../mg-components.esm.js">`. `commun.css` ne porte que de la mise en page, en tokens `--mg-b-*`.

**Connexion** : `mg-form` avec `mg-input-text` (identifiant) et `mg-input-password`, message d'échec unique. **Changement de mot de passe** : trois champs, imposé quand `doitChangerMotDePasse` est vrai. **Accueil** : pour un administrateur, trois accès et un bandeau (année courante, total restant) ; pour un professeur, redirection vers `mon-espace.html`. La navigation commune affiche l'identité connectée et un bouton de déconnexion, et ne montre que les entrées permises par le rôle.

- [ ] **Step 4: Lancer le test, puis vérifier à l'œil**

Run: `node --test test/api/pages.test.js` → PASS.
Puis `npm start`, ouvrir `http://localhost:3000` : redirection vers l'amorçage sur base vierge, aucune erreur en console.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: socle du front MGDIS, connexion et accueil"
```

---

### Task 15: Écrans d'amorçage et d'administration

**Files:**
- Create: `public/amorcage.html`, `public/js/amorcage.js`, `public/administration.html`, `public/js/administration.js`
- Test: `test/api/pages.test.js` (compléter)

**Interfaces:**
- Consumes: `api.js` / `commun.js` (T14), routes amorçage (T7), professeurs et comptes (T8), dotations (T9).

- [ ] **Step 1: Écrire le test qui échoue**

```js
test('GET /amorcage.html et /administration.html sont servies', () => { /* 200 chacune */ });
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `node --test test/api/pages.test.js` — Expected: FAIL.

- [ ] **Step 3: Implémenter les deux écrans**

**Amorçage** : un `mg-form` demandant l'année scolaire (pré-remplie d'après la date du jour) et le compte administrateur (identifiant, mot de passe, confirmation), puis redirection vers l'administration. La page refuse de s'afficher si `GET /api/amorcage` rend `necessaire: false`.

**Administration** : trois sections `<h2>`. *Professeurs et comptes* : `mg-table` (nom, prénom, état, état du compte) avec `mg-form` d'ajout, et par ligne les actions créer un compte / réinitialiser le mot de passe / activer-désactiver. Le mot de passe initial s'affiche dans un `mg-modal` avec un avertissement qu'il ne sera plus jamais montré. *Dotations* : sélecteur d'année, une ligne par professeur actif avec `mg-input-numeric` et un `mg-input-text` de motif exigé dès que le montant change. *Nouvelle année scolaire* : `mg-button` vers `cloture.html`.

- [ ] **Step 4: Lancer le test, puis vérifier à l'œil**

Run: `node --test test/api/pages.test.js` → PASS.
Puis, base vierge : amorçage, création de trois professeurs, d'un compte pour l'un d'eux, et de leurs dotations ; recharger, tout est là.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: écrans d'amorçage et d'administration"
```

---

### Task 16: Écran de saisie d'une dépense

**Files:**
- Create: `public/saisie.html`, `public/js/saisie.js`
- Test: `test/api/pages.test.js` (compléter)

**Interfaces:**
- Consumes: `GET /api/annees`, `GET /api/professeurs?actifs=true`, `GET /api/synthese`, `POST /api/depenses`.

- [ ] **Step 1: Écrire le test qui échoue**

```js
test('GET /saisie.html est servie', () => { /* 200 */ });
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `node --test test/api/pages.test.js` — Expected: FAIL.

- [ ] **Step 3: Implémenter l'écran de saisie**

Disposition de la spec, dans un `mg-form` écouté sur `form-submit` : `mg-input-select` d'année puis de professeur, encart de solde, `mg-input-date`, `mg-input-text` (libellé), `mg-input-numeric` (montant), `mg-input-file`. L'encart se recharge à chaque changement d'année ou de professeur et affiche la part reportée quand elle n'est pas nulle ; sans dotation sur l'année, il le dit et renvoie vers l'administration sans empêcher la saisie. Montant supérieur au restant : `mg-message` d'avertissement, validation toujours possible. Après succès : confirmation avec le nouveau solde, champs libellé / montant / fichier vidés, année et professeur conservés.

- [ ] **Step 4: Lancer le test, puis vérifier à l'œil**

Run: `node --test test/api/pages.test.js` → PASS.
Puis Professeur - Saisir une dépense avec un PDF : le solde diminue d'autant, le fichier est dans `documents/<annee>/`.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: écran de saisie d'une dépense"
```

---

### Task 17: Écran de vue d'ensemble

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

Run: `node --test test/api/pages.test.js` — Expected: FAIL.

- [ ] **Step 3: Implémenter la vue d'ensemble**

`mg-input-select` d'année, `mg-table` (dotation, dépensé, restant) et ligne de totaux, restant négatif en couleur d'alerte du design system. Chaque professeur se déplie (`mg-details`) sur ses dépenses : date, libellé, montant, lien de téléchargement ou mention « aucun justificatif », et `mg-button` *modifier* et *supprimer*. *Modifier* ouvre un `mg-modal` reprenant les champs de la saisie, année d'imputation comprise ; *supprimer* un `mg-modal` de confirmation rappelant libellé et montant. Après une modification ou une suppression sur une année autre que la courante, un `mg-message` signale que les dotations des années suivantes ont pu changer. Bandeau dès que l'année affichée n'est pas l'année courante.

- [ ] **Step 4: Lancer le test, puis vérifier à l'œil**

Run: `node --test test/api/pages.test.js` → PASS.
Puis : corriger le montant d'une dépense (restant et total suivent), supprimer une dépense (son fichier se retrouve dans `documents/<annee>/supprimes/`).

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: écran de vue d'ensemble"
```

---

### Task 18: Écran de clôture d'année

**Files:**
- Create: `public/cloture.html`, `public/js/cloture.js`
- Test: `test/api/pages.test.js` (compléter)

**Interfaces:**
- Consumes: `GET /api/annees/cloture?annee=`, `POST /api/annees/cloture` (T12).

- [ ] **Step 1: Écrire le test qui échoue**

```js
test('GET /cloture.html est servie', () => { /* 200 */ });
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `node --test test/api/pages.test.js` — Expected: FAIL.

- [ ] **Step 3: Implémenter l'écran de clôture**

`mg-table` d'une ligne par professeur actif : restant de l'année source, `mg-input-numeric` pré-rempli, `mg-input-checkbox` « reporter le restant ». Sous le tableau, la dotation totale résultante se met à jour en direct. `mg-modal` de confirmation rappelant l'année cible et le nombre de professeurs. Sur 409, un `mg-message` explique que l'année cible a déjà des dotations.

- [ ] **Step 4: Lancer le test, puis vérifier à l'œil**

Run: `node --test test/api/pages.test.js` → PASS.
Puis clôturer avec un report coché et un décoché, et vérifier dans la vue d'ensemble que la dotation reportée vaut le restant de l'année précédente.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: écran de clôture d'année scolaire"
```

---

### Task 19: Écran « Mon espace » du professeur

**Files:**
- Create: `public/mon-espace.html`, `public/js/mon-espace.js`
- Test: `test/api/pages.test.js` (compléter)

**Interfaces:**
- Consumes: `GET /api/mon-espace?annee=`, `GET /api/mon-espace/depenses/:id/document` (T13).

- [ ] **Step 1: Écrire le test qui échoue**

```js
test('GET /mon-espace.html est servie', () => { /* 200 */ });
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `node --test test/api/pages.test.js` — Expected: FAIL.

- [ ] **Step 3: Implémenter l'espace professeur**

Disposition de la spec : salutation nommée, sélecteur d'année limité aux années du professeur, encart de solde (dotation avec sa part reportée, déjà dépensé, restant), puis la liste de ses dépenses avec lien de téléchargement ou tiret. Lecture seule : aucun bouton d'action, et une ligne indiquant qu'une erreur se signale au gestionnaire. La navigation d'un professeur ne propose que son espace, le changement de mot de passe et la déconnexion.

- [ ] **Step 4: Lancer le test, puis vérifier à l'œil**

Run: `node --test test/api/pages.test.js` → PASS.
Puis se connecter avec un compte professeur : son solde et ses dépenses s'affichent, le menu ne propose rien d'autre, et `vue-ensemble.html` saisi à la main renvoie un refus.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: écran Mon espace pour les professeurs"
```

---

### Task 20: Sauvegarde, restitution et README

**Files:**
- Create: `scripts/sauvegarde.js`, `scripts/restitution.js`, `README.md`
- Modify: `package.json`
- Test: `test/sauvegarde.test.js`

**Interfaces:**
- Consumes: configuration d'environnement (T1), dépôts pour les assertions (T6).
- Produces: `npm run sauvegarde`, `npm run restitution <archive>`.

- [ ] **Step 1: Écrire le test qui échoue**

```js
test('une sauvegarde se restitue à l’identique', async () => {
  // base de test peuplée + un fichier dans documents/ → sauvegarde → vider base et dossier
  // → restitution → professeurs, comptes, dotations, dépenses et fichier retrouvés
});
test('la restitution refuse une archive inexistante avec un message clair', () => {});
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `node --test test/sauvegarde.test.js` — Expected: FAIL.

- [ ] **Step 3: Implémenter les deux scripts et le README**

`sauvegarde.js` exécute `docker compose exec -T mongo mongodump --archive --db=<base>` (les outils Mongo ne sont pas installés sur le poste), écrit le flux dans `SAUVEGARDE_DIR/<horodatage>/base.archive` et copie `documents/` à côté. `restitution.js` fait l'inverse avec `mongorestore --archive --drop`. Les deux refusent de tourner si Docker ne répond pas, avec un message explicite.

`README.md` : prérequis, démarrage, amorçage, création d'un compte professeur et remise du mot de passe, où sont les documents, sauvegarde et restitution, que faire si la base est injoignable, et une section « Pour ouvrir l'outil aux professeurs » listant ce qui reste à faire (machine allumée, adresse stable, HTTPS, `COOKIE_SECURE=true`, écoute hors boucle locale, sauvegarde automatisée).

- [ ] **Step 4: Lancer la suite complète**

Run: `npm test` — Expected: PASS sur tous les fichiers.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: scripts de sauvegarde et de restitution, README"
```
