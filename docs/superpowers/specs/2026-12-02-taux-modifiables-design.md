# Taux par élève modifiables — conception courte

## Intention

Les trois multiplicateurs (montant alloué 52,50 €, part de l'école 12,50 €, extra-scolaire 42,50 € par élève)
changent parfois. Ils doivent pouvoir se modifier, et le site doit toujours afficher les taux réellement
appliqués à l'année affichée, jamais des valeurs écrites en dur.

## Ce qui est décidé (par la gestionnaire)

- Les taux se saisissent dans **« Créer l'année suivante »** (pré-remplis avec ceux de l'année en cours)
  **et** se corrigent pour une année existante dans **l'administration** (formulaire « Année et dotations »).
- La somme à partager entre professeurs est toujours **montant alloué − budget de l'école** ;
  l'extra-scolaire reste un budget à part, hors du montant alloué.

## Mes choix (à corriger si besoin)

- Taux saisis en euros (2 décimales), stockés en centimes sur la fiche d'année (`tauxParEleve`,
  `tauxAdministratif`, `tauxExtraScolaire`), comme aujourd'hui. Chacun : entier de centimes, positif ou nul.
- Dans l'administration, changer un taux déjà enregistré demande un motif et est journalisé, comme le
  nombre d'élèves et le montant forcé (`modifications`).
- Contrôle : le montant alloué doit couvrir la part de l'école (règle existante de `calculerRepartition`) ;
  une part de l'école supérieure au montant par élève est donc refusée.
- La part des tranches (75 % / 25 %) ne change pas et n'est pas saisissable.
- Affichage : le récapitulatif de l'administration, l'aide de l'administration, l'aperçu et l'aide de
  « Créer l'année suivante », les cartes budget des pages École et Extra-scolaire lisent les taux de l'API.
  Les paragraphes fixes des pages École / Extra-scolaire et la carte de l'accueil ne citent plus de chiffre.

## Approches considérées

1. Taux sur la fiche d'année, saisis aux deux endroits (retenue : le stockage existe déjà, chaque année garde
   les siens, l'historique reste juste).
2. Taux globaux dans les paramètres : écartée, changer un taux réécrirait les années passées.

## Contrat d'API

- `GET /api/annees/:annee` et `POST /api/annees/apercu` : `taux: { tauxParEleve, tauxAdministratif, tauxExtraScolaire }`.
- `PUT /api/annees/:annee` et `POST /api/annees/apercu` acceptent ces trois champs (facultatifs).
- `GET /api/annees/cloture` : `tauxProposes` (ceux de l'année source, sinon par défaut).
- `POST /api/annees/cloture` accepte les trois champs (facultatifs : sinon ceux de l'année source).
- `GET /api/administratif` et `GET /api/extra-scolaire` : `taux` (centimes par élève de ce budget, `null` sans fiche).
