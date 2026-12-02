# Budget extra-scolaire Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ajouter une page « Extra-scolaire » (budget à part : élèves de l'école × 42,50 €) identique à « École », par un modèle commun instancié deux fois.

**Architecture:** Le dépôt, les routes et le script de page de « École » deviennent des fabriques paramétrées (collection, préfixe d'adresse, calcul du budget, libellés). « École » les instancie avec ses valeurs actuelles (aucune adresse ni donnée ne change) ; « Extra-scolaire » avec `depensesExtraScolaires`, `/api/extra-scolaire`, `extra-scolaire.html`. Le taux `tauxExtraScolaire` vit dans la fiche de l'année comme les autres taux.

**Tech Stack:** Node 22 ESM, Fastify 5, MongoDB, node:test, front vanilla + mg-components 6.33.0.

**Spec:** `docs/superpowers/specs/2026-12-01-extra-scolaire-design.md`

## Global Constraints

- Montants en centimes entiers ; taux extra-scolaire par défaut 4250 ; 140 élèves → budget 595000.
- Budget `null` sans fiche ou sans `elevesEcole` ; le montant alloué forcé n'a aucun effet sur lui.
- Rien ne touche à la synthèse, aux dotations, aux tranches ni au calcul de l'année.
- « École » garde ses adresses (`/api/administratif`, `administratif.html`), sa collection et ses messages.
- Front : aucune couleur en dur, seulement des tokens `--mg-b-*` ; mg-form `label-on-top`, pas de `<form>` natif ; un seul h1.
- Message 404 extra-scolaire : « Cette dépense extra-scolaire n’existe pas. »

## Review Focus

- Une dépense extra-scolaire n'apparaît jamais dans `/api/administratif` (et inversement).
- Une fiche créée avant ce changement (sans `tauxExtraScolaire`) donne 595000 pour 140 élèves.
- La création d'année recopie le `tauxExtraScolaire` de l'année source (y compris quand la source n'en a pas → 4250).
- Un professeur reçoit 403 sur toutes les routes `/api/extra-scolaire`.
- La page « École » se comporte exactement comme avant (mêmes libellés, mêmes appels).

---

### Task 1: Taux extra-scolaire dans la fiche et calcul du budget

**Files:**
- Modify: `src/domaine/repartition.js` (TAUX_DEFAUT, `tauxDe`, `budgetExtraScolaire`)
- Modify: `src/routes/fiches.js` (`tauxPour` et l'aperçu utilisent `tauxDe`)
- Modify: `src/domaine/cloture.js` (utilise `tauxDe`)
- Test: `test/domaine/repartition.test.js`, `test/domaine/cloture.test.js`, `test/api/fiches.test.js`

**Interfaces:**
- Produces: `TAUX_DEFAUT.tauxExtraScolaire === 4250` ; `tauxDe(fiche | null) → { tauxParEleve, tauxAdministratif, partTranche1, tauxExtraScolaire }` (champ manquant → 4250 ; `null` → copie de TAUX_DEFAUT) ; `budgetExtraScolaire(fiche | null) → number | null`.

- [ ] Tests (rouges d'abord) : `budgetExtraScolaire({elevesEcole:140, ...TAUX_DEFAUT})===595000` ; idem sans champ `tauxExtraScolaire` → 595000 ; `montantAlloueForce: 800000` → 595000 ; `elevesEcole:null` → null ; `null` → null ; `tauxDe({tauxParEleve:6000,tauxAdministratif:1000,partTranche1:80})` → `tauxExtraScolaire 4250` ; clôture depuis une fiche à `tauxExtraScolaire: 5000` → fiche cible à 5000 ; nouvelle fiche par l'API sans précédente → 4250.
- [ ] Implémenter, `npm test -- test/domaine test/api/fiches.test.js test/api/cloture.test.js` vert.

### Task 2: Dépôt et routes communs, instanciés pour l'école et l'extra-scolaire

**Files:**
- Create: `src/depots/depenses-budget.js` (`creerDepotDepensesBudget(db, nomCollection)`), remplace `src/depots/depenses-administratives.js`
- Create: `src/routes/budget-a-part.js` (`routesBudgetAPart(api, { obtenirDepots, stockage, budget })`), remplace `src/routes/administratif.js`
- Create: `src/domaine/budgets.js` : `BUDGETS = { ecole: {prefixe:'administratif', depot:'depensesAdministratives', budgetDe, introuvable:'Cette dépense de l’école n’existe pas.'}, extraScolaire: {prefixe:'extra-scolaire', depot:'depensesExtraScolaires', budgetDe: budgetExtraScolaire, introuvable:'Cette dépense extra-scolaire n’existe pas.'} }`
- Modify: `src/application.js` (deux dépôts, deux enregistrements), `src/base.js` (index `{annee:1}` sur `depensesExtraScolaires`), `test/aide/base.js` (COLLECTIONS)
- Test: `test/api/administratif.test.js` paramétré sur les deux budgets (préfixe, collection, budget attendu 175000 / 595000, reste de dépassement, message 404) ; test de séparation ; `test/depots/depenses-budget.test.js`.

- [ ] Paramétrer les tests (rouges pour l'extra-scolaire), implémenter, `npm test -- test/api/administratif.test.js test/depots` vert.

### Task 3: Page « Extra-scolaire » sur un script de page commun

**Files:**
- Create: `public/js/budget-a-part.js` (`demarrerBudgetAPart({ page, prefixe, nom })` : toute la logique actuelle de `administratif.js`, adresses `/api/${prefixe}`, libellés « Budget ${nom} … »)
- Modify: `public/js/administratif.js` → `demarrerBudgetAPart({ page:'administratif', prefixe:'administratif', nom:'de l’école' })`
- Create: `public/js/extra-scolaire.js`, `public/extra-scolaire.html` (copie de `administratif.html`, titre/h1 « Extra-scolaire », texte : élèves × 42,50 €, budget à part)
- Modify: `public/js/commun.js` (entrée `{ page:'extra-scolaire', href:'extra-scolaire.html', libelle:'Extra-scolaire' }` après École), `public/index.html` (carte), `README.md`
- Test: `test/api/pages.test.js` (page servie, plan du menu, carte d'accueil, le module commun n'appelle que `/api/${prefixe}` et `/api/annees`, les libellés « École » inchangés).

- [ ] Tests rouges, implémenter, `node --test test/api/pages.test.js` vert, vérification Chrome (budget 5 950 €, saisie, modification, suppression, séparation d'avec École), puis `npm test` complet.
