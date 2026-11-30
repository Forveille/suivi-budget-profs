# Année civile et dotation en deux tranches — plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Passer l'outil de l'année scolaire saisie à la main à l'année civile, avec une dotation calculée depuis les effectifs et versée en deux tranches (75 % / 25 %), partagée au centime près.

**Architecture:** Les effectifs et les paramètres de l'année sont enregistrés (collection `annees`, champs d'effectifs sur `dotations`). Tous les montants sont dérivés à la lecture par un module de domaine pur (`src/domaine/repartition.js`), comme le report l'est déjà par `soldes.js`. Les routes chargent, délèguent au domaine et écrivent ; le front appelle une route d'aperçu sans écriture au lieu de dupliquer le calcul.

**Tech Stack:** Node 22 (ESM), Fastify 5, MongoDB 7 (driver), `node:test`, front statique MGDIS (`@mgdis/mg-components` 6.33.0) sans build.

**Spec:** `docs/superpowers/specs/2026-11-30-annee-civile-tranches-design.md` (à lire en entier avant toute tâche ; la conception initiale `docs/superpowers/specs/2026-11-27-suivi-budget-profs-design.md` reste valable pour le reste).

## Global Constraints

- Montants en **centimes entiers** partout (base, API, domaine). Effectifs : entiers ≥ 0, ou `null` (non saisi).
- Taux par défaut : `tauxParEleve: 5250`, `tauxAdministratif: 1250`, `partTranche1: 75`.
- Année : chaîne de 4 chiffres (`"2026"`). Champs renommés : `anneeScolaire` → `annee`, `anneeScolaireCourante` → `anneeCourante`. Plus aucune occurrence de `anneeScolaire`, `2026-2027` ni « année scolaire » dans `src/`, `public/`, `scripts/`, `test/` et le README à la fin.
- Seul le **montant alloué** se force à la main ; aucun montant de professeur ne se saisit.
- Somme des parts d'une tranche = enveloppe de la tranche, **exactement**.
- Toute modification d'une valeur existante (non `null`) exige un motif et est journalisée dans `modifications` ; la première saisie d'une valeur vide n'en exige pas.
- Erreurs : `erreurValidation` / `erreurConflit` / `erreurIntrouvable` de `src/erreurs.js`, réponses `{ message, details }`.
- L'espace professeur ne sort **jamais** d'effectif ni de part d'un collègue, ni les chiffres de l'école.
- Interface en français ; design system MGDIS, pas de couleur en dur, pas de `style=""` (gardes de `test/api/pages.test.js`).
- Tests : `npm test` (base Docker démarrée, base `suivi-budget-profs-test`). Une tâche n'est finie que si **toute** la suite passe.
- Ne pas toucher aux modifications non commitées du logo (fichiers `public/*.html`, `commun.css`, `logo-jmb.png`, `README.md`, `package-lock.json`) sauf pour les lignes que la tâche change ; ne jamais les `git add` en bloc : ajouter les fichiers un par un, et pour un fichier déjà modifié par le logo, l'inclure (le logo part avec, c'est accepté).

## Review Focus

1. **Montant alloué forcé sous l'administratif** (ex. 1 000 € pour 140 élèves) → refus 400 « Le montant alloué ne couvre pas l'administratif (1 750,00 €). », rien d'écrit. Test : Tâche 2 et Tâche 5.
2. **Désactiver un professeur sans dotation ni fiche sur l'année courante** (ou sans année courante) → la désactivation réussit, sans erreur. Test : Tâche 7.
3. **L'espace professeur ne révèle rien des collègues** → les clés de la réponse `/api/mon-espace` sont exactement la liste prévue. Test : Tâche 8.
4. **Effectifs mal formés** (`25.5`, `-1`, `"25"`, `"abc"`) → refus 400 ; `null` accepté comme « vide ». Test : Tâche 5.
5. **Année avec dotations mais sans fiche** (ou fiche sans `elevesEcole`) → montants « à saisir » (`null`), soldes = report − dépenses, aucune exception. Test : Tâche 2 et Tâche 8.

---

### Task 1: Année civile et renommage des champs

Tâche mécanique, sans changement de règle : à la fin, l'outil fonctionne comme avant mais sur `"2026"`.

**Files:**
- Modify: `src/domaine/annees.js`, `src/base.js`, `src/depots/{depenses,dotations,parametres}.js`, `src/domaine/{cloture,soldes,fichiers}.js`, `src/stockage.js`, `src/routes/*.js` (tout ce qui contient `anneeScolaire`), `public/*.html`, `public/js/*.js`, `scripts/*.js`, `README.md`
- Test: tous les fichiers de `test/` qui contiennent `anneeScolaire` ou `2026-2027`

**Interfaces:**
- Produces (`src/domaine/annees.js`) : `estAnneeValide(valeur): boolean` (`/^\d{4}$/` et `2000 ≤ n ≤ 2999`), `anneePour(date: Date): string` (`String(date.getFullYear())`), `anneePrecedente(annee): string`, `anneeSuivante(annee): string`. `anneeScolairePour` disparaît.
- Produces (`public/js/calculs.js`) : `anneeDu(date)` remplace `anneeScolaireDu` (même règle que `anneePour`).
- Produces : dépôt paramètres `lire() → { _id, anneeCourante }`, `ecrire({ anneeCourante })` ; index `dotations (professeurId, annee)` unique, `depenses (annee, professeurId)`.

- [ ] **Step 1: Réécrire `test/domaine/annees.test.js`**

```js
assert.equal(estAnneeValide('2026'), true);
for (const v of ['2026-2027', '26', '1999', '3000', 2026, null]) assert.equal(estAnneeValide(v), false);
assert.equal(anneePour(new Date(2026, 0, 1)), '2026');
assert.equal(anneePour(new Date(2026, 11, 31)), '2026');
assert.equal(anneePrecedente('2026'), '2025');
assert.equal(anneeSuivante('2026'), '2027');
```

- [ ] **Step 2: `npm test` → FAIL** sur `annees.test.js` (`anneePour` non exporté).
- [ ] **Step 3: Implémenter `annees.js`, puis renommer partout** : `anneeScolaire` → `annee`, `anneeScolaireCourante` → `anneeCourante`, valeurs `'2026-2027'` → `'2026'` (et `'2025-2026'` → `'2025'`, etc.) dans le code et les tests, messages « doit avoir la forme « 2026 » », libellés d'interface « Année scolaire » → « Année ». Le paramètre de requête reste `?annee=`. Les justificatifs se rangent sous `documents/2026/`.
- [ ] **Step 4: Vérifier** : `npm test` → tout PASS ; `grep -rn "anneeScolaire\|2026-2027\|nnée scolaire" src public scripts test README.md` → aucune ligne.
- [ ] **Step 5: Commit** `refactor: année civile (AAAA) et renommage anneeScolaire → annee`

---

### Task 2: Domaine — répartition de l'année

**Files:**
- Create: `src/domaine/repartition.js`
- Test: `test/domaine/repartition.test.js`

**Interfaces:**
- Produces :
  - `TAUX_DEFAUT = { tauxParEleve: 5250, tauxAdministratif: 1250, partTranche1: 75 }`
  - `partagerAuProrata(enveloppe: number, poids: Array<{ cle: string, poids: number }>): Map<string, number>` — méthode du plus fort reste ; égalité de reste départagée par l'**ordre du tableau** ; poids total 0 → toutes les parts à 0.
  - `calculerRepartition(fiche: FicheAnnee | null, dotations: Array<{ professeurId, elevesTranche1, elevesTranche2 }>, ordre: string[]): Repartition`
    - `ordre` : identifiants de professeurs triés (nom, prénom, `_id`) ; les dotations sont parcourues dans cet ordre (un `professeurId` absent de `ordre` va à la fin, trié par identifiant).
    - `Repartition = { complete: boolean, montantCalcule, montantAlloue, administratif, aPartager, enveloppe1, enveloppe2, elevesTranche1Total, elevesTranche2Total, tranche2Repartie: boolean, parts: Map<professeurId, { part1, part2 }> }`
    - `complete === false` quand `fiche` est `null` ou `fiche.elevesEcole === null` : tous les montants valent `null`, toutes les parts `{ part1: 0, part2: 0 }`.
    - `tranche2Repartie` : vrai si au moins un `elevesTranche2 > 0`.
    - `aPartager < 0` → `erreurValidation('Le montant alloué ne couvre pas l’administratif (<enEuros(administratif)> €).', { champ: 'montantAlloueForce' })`.
  - `FicheAnnee = { _id: '2026', elevesEcole: number|null, montantAlloueForce: number|null, tauxParEleve, tauxAdministratif, partTranche1, modifications, creeLe }`

- [ ] **Step 1: Écrire les tests**

```js
const fiche = (elevesEcole, montantAlloueForce = null) => ({ _id: '2027', elevesEcole, montantAlloueForce, ...TAUX_DEFAUT });
const dot = (professeurId, elevesTranche1, elevesTranche2 = null) => ({ professeurId, elevesTranche1, elevesTranche2 });
const ordre = ['a', 'b', 'c', 'd', 'e'];

test('exemple de référence : tranche 1', () => {
  const r = calculerRepartition(fiche(140), [dot('a', 25), dot('b', 25), dot('c', 25), dot('d', 25), dot('e', 40)], ordre);
  assert.equal(r.montantCalcule, 735000); assert.equal(r.montantAlloue, 735000);
  assert.equal(r.administratif, 175000); assert.equal(r.aPartager, 560000);
  assert.equal(r.enveloppe1, 420000); assert.equal(r.enveloppe2, 140000);
  assert.deepEqual([...r.parts.values()].map((p) => p.part1), [75000, 75000, 75000, 75000, 120000]);
  assert.equal(r.tranche2Repartie, false);
});

test('exemple de référence : tranche 2, partage exact au plus fort reste', () => {
  const r = calculerRepartition(fiche(140), [dot('a', 25, 23), dot('b', 25, 27), dot('c', 25, 29), dot('d', 25, 25), dot('e', 40, 40)], ordre);
  assert.deepEqual([...r.parts.values()].map((p) => p.part2), [22361, 26250, 28194, 24306, 38889]);
  assert.equal(r.elevesTranche2Total, 144);
  assert.equal(r.tranche2Repartie, true);
});

test('montant alloué forcé : l’administratif reste élèves × 12,50', () => {
  const r = calculerRepartition(fiche(140, 750000), [], ordre);
  assert.equal(r.aPartager, 575000); assert.equal(r.enveloppe1, 431250); assert.equal(r.enveloppe2, 143750);
});

test('l’enveloppe 1 s’arrondit au centime, moitié vers le haut ; la 2 prend le complément', () => {
  const r = calculerRepartition(fiche(0, 100001), [], ordre); // administratif 0
  assert.equal(r.enveloppe1, 75001); assert.equal(r.enveloppe2, 25000);
});

test('égalité de reste : l’ordre donné départage', () => {
  assert.deepEqual([...partagerAuProrata(100, [{ cle: 'x', poids: 1 }, { cle: 'y', poids: 1 }, { cle: 'z', poids: 1 }]).values()], [34, 33, 33]);
});

test('aucun effectif : parts à 0', () => { /* partagerAuProrata(100, [{cle:'x',poids:0}]) → x: 0 */ });
test('fiche absente ou sans élèves : incomplète, montants null, parts à 0', () => { /* fiche null puis fiche(null) */ });
test('montant forcé sous l’administratif : refus', () => {
  assert.throws(() => calculerRepartition(fiche(140, 100000), [], ordre), /ne couvre pas l’administratif \(1 750,00 €\)/);
});
```

- [ ] **Step 2: `node --test test/domaine/repartition.test.js` → FAIL** (module absent).
- [ ] **Step 3: Implémenter** `src/domaine/repartition.js`. `enveloppe1 = Math.floor((aPartager * partTranche1 + 50) / 100)` ; effectif `null` = poids 0.
- [ ] **Step 4: Relancer → PASS**, puis `npm test` → PASS.
- [ ] **Step 5: Commit** `feat: répartition de l'année en deux tranches au plus fort reste`

---

### Task 3: Domaine — soldes et clôture sur les parts

**Files:**
- Modify: `src/domaine/soldes.js`, `src/domaine/cloture.js`
- Test: `test/domaine/soldes.test.js`, `test/domaine/cloture.test.js`

**Interfaces:**
- Consumes : `calculerRepartition`, `FicheAnnee` (Task 2).
- Produces :
  - `enrichirDotations(fiches: FicheAnnee[], dotations: Dotation[], ordre: string[]): { dotations: DotationCalculee[], repartitions: Map<annee, Repartition> }` dans `src/domaine/soldes.js` — `DotationCalculee = Dotation & { part1, part2 }`. Une année dont le calcul lève (`aPartager < 0`, ne peut arriver que par la base) laisse l'erreur remonter.
  - `calculerSoldes(dotations: DotationCalculee[], depenses)` rend par année `{ annee, tranche1, tranche2, report, dotation, depense, restant }` avec `dotation = tranche1 + tranche2 + report`. Le report garde sa mécanique actuelle.
  - `preparerCloture({ anneeSource, professeurs, dotationsParProfesseur, depensesParProfesseur, ficheSource })` : lignes `{ professeurId, nom, prenom, restant, elevesTranche1Propose }` (effectif T1 de l'année source ou `null`), plus `elevesEcolePropose` (fiche source ou `null`) et `anneeCible`.
  - `construireAnnee({ anneeCible, elevesEcole, montantAlloueForce, choix, ficheExistante, dotationsExistantes, ficheSource, maintenant })` → `{ fiche, dotations }`. Conflit si `ficheExistante` ou des dotations existent. `choix: [{ professeurId, elevesTranche1, reportActif }]`. Taux recopiés de `ficheSource`, sinon `TAUX_DEFAUT`. `elevesTranche2: null` partout. Valide `aPartager ≥ 0` via `calculerRepartition`. Remplace `construireDotations`.

- [ ] **Step 1: Adapter les tests** : dans `soldes.test.js`, `dot(annee, part1, reportActif, part2 = 0)` produit `{ annee, part1, part2, reportActif }` ; chaque `deepEqual` attend `{ annee, tranche1, tranche2, report, dotation, depense, restant }`. Ajouter :

```js
test('une seule enveloppe : les deux tranches s’additionnent', () => {
  const s = calculerSoldes([{ annee: '2027', part1: 75000, part2: 22361, reportActif: false }], [{ annee: '2027', montant: 50000 }]);
  assert.equal(s['2027'].dotation, 97361); assert.equal(s['2027'].restant, 47361);
});
test('enrichirDotations : année sans fiche → parts à 0', () => { /* fiches [], une dotation 2026 → part1 0, part2 0 */ });
```

Dans `cloture.test.js` : `construireAnnee` sur l'exemple (140 élèves, 5 choix) rend une fiche `{ _id: '2027', elevesEcole: 140, montantAlloueForce: null, ...TAUX_DEFAUT, modifications: [] }` et 5 dotations `elevesTranche2: null` ; refus si fiche cible existante (`erreurConflit`) ; refus d'un effectif `-1` ou `2.5` ; refus `montantAlloueForce` sous l'administratif.
- [ ] **Step 2: `npm test` → FAIL** sur ces fichiers.
- [ ] **Step 3: Implémenter.**
- [ ] **Step 4: `npm test` → PASS** (les routes qui appellent encore l'ancienne forme sont adaptées dans les tâches suivantes ; si des tests d'API cassent ici, adapter le strict minimum dans la route pour garder la suite verte : `part1 = montantInitial` n'existe plus, donc router via `enrichirDotations` avec `fiches = []`).
- [ ] **Step 5: Commit** `feat: soldes et création d'année sur les deux tranches`

---

### Task 4: Dépôts — fiches d'année et dotations à effectifs

**Files:**
- Create: `src/depots/annees.js`
- Modify: `src/depots/dotations.js`, `src/application.js` (`creerDepots`), `src/base.js` (rien à indexer : `_id` suffit), `test/aide/base.js` (ajouter `'annees'` à `COLLECTIONS`), `scripts/sauvegarde.js` / `scripts/restitution.js` si la liste des collections y est écrite
- Test: `test/depots/depots.test.js`

**Interfaces:**
- Produces `creerDepotAnnees(db)` : `lire(annee): FicheAnnee|null`, `lister(): FicheAnnee[]` (triées par `_id`), `creer(fiche): FicheAnnee` (duplicata → erreur Mongo 11000), `modifier(annee, champs, motif, maintenant = new Date())` (même journalisation que `dotations.modifier` : une entrée par champ changé, rien si rien ne change).
- `dotations` : le document porte `{ professeurId, annee, elevesTranche1, elevesTranche2, reportActif, modifications, creeLe }` ; `insererPlusieurs`, `modifier`, `listerParAnnee`, `parProfesseurEtAnnee` gardent leur signature. Ajouter `listerTout(): Dotation[]`.
- `professeurs.lister()` trie par `{ nom: 1, prenom: 1, _id: 1 }` (sert d'`ordre`).

- [ ] **Step 1: Tests** : créer puis lire une fiche ; `modifier('2027', { montantAlloueForce: 750000 }, 'devis')` journalise `{ champ: 'montantAlloueForce', ancienneValeur: null, nouvelleValeur: 750000, motif: 'devis' }` ; second `creer` du même `_id` → rejet code 11000 ; `lister()` triée.
- [ ] **Step 2: FAIL.** - [ ] **Step 3: Implémenter.** - [ ] **Step 4: `npm test` → PASS.**
- [ ] **Step 5: Commit** `feat: dépôt des fiches d'année`

---

### Task 5: API — fiche d'année, effectifs et aperçu

**Files:**
- Create: `src/routes/chargement.js`, `src/routes/fiches.js` (routes `/annees/:annee…`, à enregistrer **avant** `routesCloture` pour ne pas masquer `/annees/cloture` : `/annees/cloture` est une route statique, Fastify la préfère, mais tester le cas)
- Modify: `src/routes/dotations.js`, `src/application.js`, `src/autorisation.js` (nouvelles routes : gestionnaire seul, comme `/dotations`)
- Test: `test/api/fiches.test.js`, `test/api/dotations.test.js`

**Interfaces:**
- Produces `chargerCalculs(depots): Promise<{ professeurs, fiches, dotations: DotationCalculee[], repartitions, depenses }>` dans `chargement.js` (un seul chargement en masse, `ordre` = `professeurs.map(p => p._id)`).
- `GET /api/annees/:annee` → `{ annee, elevesEcole, montantAlloueForce, montantCalcule, montantAlloue, administratif, aPartager, enveloppe1, enveloppe2, elevesTranche1Total, elevesTranche2Total, complete, tranche2Repartie, lignes: [{ professeurId, nom, prenom, actif, elevesTranche1, elevesTranche2, reportActif, part1, part2, report, dotation }] }` — `lignes` : professeurs actifs + inactifs qui ont une dotation sur l'année. Fiche absente → 200 avec `elevesEcole: null`, `complete: false`.
- `PUT /api/annees/:annee` body `{ elevesEcole?, montantAlloueForce?, motif? }` — crée la fiche si absente (taux de l'année précédente, sinon `TAUX_DEFAUT`) ; `montantAlloueForce: null` = revenir au calcul ; motif exigé si une valeur existante non nulle change ; valide `aPartager ≥ 0` avant d'écrire. Rend la même vue que le GET.
- `POST /api/annees/apercu` body `{ annee, elevesEcole, montantAlloueForce, effectifs: [{ professeurId, elevesTranche1, elevesTranche2 }] }` → vue calculée (même forme que le GET), **aucune écriture**. Taux : ceux de la fiche `annee` si elle existe, sinon de l'année précédente, sinon `TAUX_DEFAUT`.
- `PUT /api/dotations/:professeurId?annee=` body `{ elevesTranche1?, elevesTranche2?, reportActif?, motif? }` — `montantInitial` refusé (400, champ inconnu) ; `elevesTranche2` non nul refusé (400) pour un professeur désactivé ; motif exigé si une valeur non nulle change.
- `PUT /api/annees/:annee/tranche2` body `{ effectifs: [{ professeurId, elevesTranche2 }], motif? }` — tout ou rien : validation complète avant la première écriture ; professeurs actifs seulement ; crée la dotation (`elevesTranche1: null`, `reportActif: false`) d'un professeur qui n'en a pas ; motif exigé seulement si un effectif T2 déjà non nul change. Rend la vue du GET.
- Effectif valide : `null` ou `Number.isSafeInteger(n) && n >= 0`. Message : « Le champ « elevesTranche1 » doit être un nombre entier d’élèves, positif ou nul. »

- [ ] **Step 1: Tests d'API** (gestionnaire connecté) :
  - exemple de référence de bout en bout : `PUT /annees/2027 {elevesEcole:140}`, 5 `PUT /dotations` T1, `PUT /annees/2027/tranche2` (23,27,29,25,40) → `GET` rend les parts `[75000…120000]` et `[22361, 26250, 28194, 24306, 38889]`, `enveloppe2: 140000` ;
  - `PUT /annees/2027 {montantAlloueForce:100000}` → 400 « ne couvre pas l’administratif », fiche inchangée ;
  - `montantAlloueForce: 750000` puis `null` sans motif → 400 ; avec motif → 200, `montantAlloue: 735000`, deux entrées au journal ;
  - effectifs `25.5`, `-1`, `"25"`, `"abc"` → 400 ; `null` → 200 ;
  - `tranche2` avec un professeur désactivé → 400, aucune dotation modifiée ;
  - `POST /annees/apercu` ne crée ni fiche ni dotation (compter avant/après) ;
  - un professeur connecté reçoit 403 sur ces quatre routes.
- [ ] **Step 2: FAIL.** - [ ] **Step 3: Implémenter.** - [ ] **Step 4: `npm test` → PASS.**
- [ ] **Step 5: Commit** `feat: API de la fiche d'année, des effectifs et de l'aperçu`

---

### Task 6: API — création de l'année suivante (ex-clôture)

**Files:**
- Modify: `src/routes/cloture.js`
- Test: `test/api/cloture.test.js`

**Interfaces:**
- Consumes : `preparerCloture`, `construireAnnee` (Task 3), `chargerCalculs` (Task 5).
- `GET /api/annees/cloture?annee=` → sortie de `preparerCloture` (+ `restant` calculé sur les parts).
- `POST /api/annees/cloture` body `{ anneeSource, anneeCible, elevesEcole, montantAlloueForce, choix: [{ professeurId, elevesTranche1, reportActif }] }` → écrit la fiche puis les dotations, puis `anneeCourante = anneeCible` ; rend `{ anneeCourante, dotationsCreees }`. Conflit 409 si la fiche ou des dotations de l'année cible existent.

- [ ] **Step 1: Tests** : depuis 2026 (fiche 140 élèves, reports), la création de 2027 avec l'exemple rend 5 dotations et la fiche ; `GET /annees/2027` donne les parts T1 de référence et le report du restant 2026 pour les cases cochées ; seconde création → 409 ; création possible même si la fiche 2026 n'existe pas ; identifiant de professeur inconnu → 400 (règle existante conservée).
- [ ] **Step 2: FAIL.** - [ ] **Step 3: Implémenter.** - [ ] **Step 4: `npm test` → PASS.**
- [ ] **Step 5: Commit** `feat: la clôture crée l'année civile suivante avec ses effectifs`

---

### Task 7: Désactivation : la tranche 2 se repartage

**Files:**
- Modify: `src/routes/professeurs.js`
- Test: `test/api/professeurs.test.js`

**Interfaces:**
- `PUT /api/professeurs/:id { actif: false }` : si une dotation existe sur `anneeCourante` avec `elevesTranche2 !== null`, appeler `dotations.modifier(id, anneeCourante, { elevesTranche2: null }, 'désactivation')`. Aucune autre année, aucun autre champ touché. Réactiver ne restaure rien.

- [ ] **Step 1: Tests** : exemple complet sur 2027 courante, désactiver `e` → `GET /annees/2027` : part2 de `e` = 0, parts T2 des quatre autres sommant à 140000, part1 de `e` inchangée (120000), journal `motif: 'désactivation'` ; dotation 2026 de `e` intacte ; désactiver un professeur sans dotation courante, puis avec `anneeCourante` absente → 200 ; réactiver → `elevesTranche2` reste `null`.
- [ ] **Step 2: FAIL.** - [ ] **Step 3: Implémenter.** - [ ] **Step 4: `npm test` → PASS.**
- [ ] **Step 5: Commit** `feat: désactiver un professeur repartage sa tranche 2`

---

### Task 8: Synthèse et espace professeur

**Files:**
- Modify: `src/routes/synthese.js`, `src/routes/mon-espace.js`
- Test: `test/api/synthese.test.js`, `test/api/mon-espace.test.js`

**Interfaces:**
- Consumes : `chargerCalculs`, `calculerSoldes`.
- `GET /api/synthese` : chaque ligne porte `tranche1, tranche2, report, dotation, depense, restant` (plus `montantInitial`) ; en tête de réponse `{ annee, repartition: { complete, montantAlloue, administratif, aPartager, enveloppe1, enveloppe2, tranche2Repartie } }` ; totaux inchangés.
- `GET /api/mon-espace` : clés **exactement** `annee, professeur, tranche1, tranche2, tranche1Etat, tranche2Etat, report, dotation, depense, restant, annees, depenses`. `tranche1Etat ∈ { 'repartie', 'a-saisir' }` (`a-saisir` si la répartition de l'année est incomplète) ; `tranche2Etat ∈ { 'repartie', 'en-septembre', 'non-repartie', 'a-saisir' }` (`en-septembre` si non répartie et `annee === anneeCourante`, sinon `non-repartie`). Le calcul charge toutes les dotations (le partage en dépend), mais seuls les montants du professeur de la session sortent.

- [ ] **Step 1: Tests** : exemple de référence → l'espace de `e` montre `tranche1: 120000`, `tranche2Etat: 'en-septembre'` avant la saisie T2, puis `tranche2: 38889, tranche2Etat: 'repartie'` ; `Object.keys(corps).sort()` égal à la liste ci-dessus triée ; année passée sans T2 → `non-repartie` ; année sans fiche → `tranche1Etat: 'a-saisir'`, `restant = report − dépenses`, 200.
- [ ] **Step 2: FAIL.** - [ ] **Step 3: Implémenter.** - [ ] **Step 4: `npm test` → PASS.**
- [ ] **Step 5: Commit** `feat: synthèse et espace professeur en deux tranches`

---

### Task 9: Écrans

**Files:**
- Modify: `public/administration.html`, `public/js/administration.js`, `public/cloture.html`, `public/js/cloture.js`, `public/vue-ensemble.html`, `public/js/vue-ensemble.js`, `public/mon-espace.html`, `public/js/mon-espace.js`, `public/js/calculs.js`, `public/js/commun.js` (navigation)
- Create: `public/tranche2.html`, `public/js/tranche2.js`
- Test: `test/api/pages.test.js`

**Interfaces:**
- Consumes : routes des Tâches 5 à 8.
- `calculs.js` : retirer ce qui servait `montantInitial` (`dotationChange`, `corpsDotation`, `montantChange`, `dotationTotale` si plus utilisés) ; ajouter et tester `lireEffectif(saisie: string): number | null` (`''` → `null` ; entier ≥ 0 ; sinon lève « Nombre d’élèves invalide »), `ecartEffectifs(total, elevesEcole): string | null` (→ `'138 élèves répartis pour 140 dans l’école'`, `null` si égal ou si `elevesEcole` nul), `libelleTranche2(etat, montant): string` (`'en-septembre'` → `'En septembre'`, `'non-repartie'` → `'Non répartie'`, `'a-saisir'` → `'À saisir'`, sinon montant en euros), `phraseDesactivation(nom, part2, autres): string | null` (→ `'Sa tranche 2 de 223,61 € sera repartagée entre les 4 autres professeurs.'`, `null` si `part2 === 0`).

Écrans (spec, section « Écrans ») :
- **Administration** : la section « Dotations » devient « Année <annee> » : détail du calcul (élèves de l'école, montant alloué calculé/forcé avec « forcé, calcul : 7 350,00 € » et bouton « Revenir au calcul », administratif, à partager, enveloppes) ; tableau élèves T1, élèves T2, report, part T1, part T2, dotation ; ligne de total ; avertissement d'écart ; motif demandé seulement si une valeur non vide change. La modale de désactivation affiche `phraseDesactivation`. Lien « Saisir la tranche 2 (septembre) » vers `tranche2.html`.
- **Création de l'année suivante** (`cloture.html`, titre « Créer l'année <cible> ») : élèves de l'école, montant alloué (prérempli, modifiable), par professeur actif : restant, élèves T1 (préremplis avec la proposition), report ; aperçu en direct via `POST /api/annees/apercu` (réponse tardive ignorée, comme les écrans existants) ; validation.
- **Tranche 2** (`tranche2.html`) : professeurs actifs, effectif T2 prérempli avec `elevesTranche2 ?? elevesTranche1`, nouvel arrivant vide ; aperçu en direct ; bouton « Valider la tranche 2 » → `PUT /api/annees/:annee/tranche2`.
- **Vue d'ensemble** : colonnes Tranche 1, Tranche 2, Report, Dotation, Dépensé, Restant ; détail du calcul de l'année en tête.
- **Espace professeur** : tranche 1, tranche 2 (`libelleTranche2`), report, dotation, dépensé, restant.

- [ ] **Step 1: Tests** dans `pages.test.js` : les quatre fonctions ci-dessus avec leurs valeurs ; `tranche2.html` servie, `lang="fr"`, un seul h1, chargée avec son script ; adapter le compte des `h2` de l'administration.
- [ ] **Step 2: FAIL.** - [ ] **Step 3: Implémenter** les écrans. - [ ] **Step 4: `npm test` → PASS**, puis passage manuel (Chrome sans interface ou navigateur) sur l'exemple de référence : création de 2027, saisie T2, désactivation de `e`, espace professeur. Noter le résultat dans le message de commit.
- [ ] **Step 5: Commit** `feat: écrans de l'année, de la tranche 2 et de création d'année`

---

### Task 10: Remise à zéro des essais et documentation

**Files:**
- Create: `scripts/passage-annee-civile.js`
- Modify: `package.json` (script `passage-annee-civile`), `README.md`, `docs/points-reportes.md`
- Test: `test/passage-annee-civile.test.js`

**Interfaces:**
- `npm run passage-annee-civile -- <AAAA>` : refuse une année invalide ; rappelle de lancer `npm run sauvegarde` avant ; demande `oui` (comme `restitution.js`) ; puis vide `dotations`, `depenses`, `annees`, déplace `documents/` vers `documents-remplaces-<horodatage>/` (comme `restitution.js`), et écrit `parametres.anneeCourante = <AAAA>`. Garde `professeurs`, `comptes`, `sessions`.
- Exporter la fonction de travail `passerEnAnneeCivile({ db, dossierDocuments, annee })` pour le test.

- [ ] **Step 1: Test** sur la base de test et un dossier temporaire : après appel avec `'2026'`, `professeurs` et `comptes` intacts, `dotations`/`depenses`/`annees` vides, ancien dossier documents déplacé (fichier retrouvé dedans), `anneeCourante === '2026'` ; `'2026-2027'` → rejet.
- [ ] **Step 2: FAIL.** - [ ] **Step 3: Implémenter.** - [ ] **Step 4: `npm test` → PASS.**
- [ ] **Step 5: README** : année civile, règle de calcul avec l'exemple, déroulé (décembre / septembre), écran tranche 2, désactivation, commande de passage ; retirer de `points-reportes.md` les points devenus caducs (`montantInitial`, clôture par montant).
- [ ] **Step 6: Commit** `feat: script de passage à l'année civile et documentation`

**Après la Tâche 10** (par le gestionnaire, pas par l'agent) : `npm run sauvegarde`, puis `npm run passage-annee-civile -- 2026`.
