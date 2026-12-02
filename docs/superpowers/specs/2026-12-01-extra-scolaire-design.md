# Budget extra-scolaire — conception

## Intention

L'école dispose, en plus des 52,50 € par élève (part de l'école + professeurs), d'un **budget extra-scolaire à part** :
élèves de l'école en janvier × 42,50 € (5 950,00 € pour 140 élèves). Le gestionnaire veut y imputer des dépenses
(date, libellé, montant, justificatif) et en voir le récapitulatif, exactement comme sur la page « École ».

## Objectifs, non-objectifs, anti-objectifs

- Objectif : une page « Extra-scolaire » identique à « École » : choix de l'année, carte budget / dépensé / reste,
  saisie, avertissement de dépassement (non bloquant), liste avec total, modification, suppression, justificatifs.
- Non-objectif : toucher au calcul de l'année, aux tranches ou aux dotations des professeurs.
- Anti-objectif : que les dépenses extra-scolaires et celles de l'école puissent se mélanger, ou que l'une des deux
  pages diverge de l'autre au fil des corrections.

## Approches envisagées

1. Copier « École » (collection, routes, page) — rapide, mais ~300 lignes en double qui divergeront.
2. Une seule collection avec un champ `compte` — pas de doublon, mais migration des dépenses existantes et risque de mélange.
3. **Retenue (choix de l'utilisateur)** : un modèle commun paramétré (nom, taux, collection, adresse), instancié deux fois.
   « École » garde ses données et ses adresses ; « Extra-scolaire » a sa collection `depensesExtraScolaires`,
   ses routes `/api/extra-scolaire` et sa page `extra-scolaire.html`.

## Décisions

- Budget = `elevesEcole × tauxExtraScolaire` ; `null` (« budget non calculé ») sans fiche ou sans nombre d'élèves.
  Le montant alloué forcé ne change rien à ce budget.
- `tauxExtraScolaire` (centimes) est rangé dans la fiche de l'année comme les autres taux, défaut 4250,
  recopié à la création de l'année suivante. Une fiche existante sans ce champ vaut 4250. *(Choix de Claude.)*
- Gestionnaire seul : un professeur reçoit 403 (routes absentes de `ROUTES_PROFESSEUR`).
- Menu : « Extra-scolaire » juste après « École » ; carte sur l'accueil. *(Choix de Claude.)*
- Justificatifs : même stockage et mêmes règles (formats, 10 Mo, conservation à la suppression) que l'école.

## Laissé au constructeur

La forme exacte du modèle commun (fabrique de dépôt, de routes, script de page paramétré) et le découpage des fichiers,
tant que « École » garde son comportement, ses adresses et ses tests.
