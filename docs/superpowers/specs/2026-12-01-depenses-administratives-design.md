# Dépenses administratives — conception

Décidé avec le gestionnaire le 1er décembre 2026.

## Pourquoi

Chaque année, une part du montant alloué est réservée à l'administratif :
élèves de l'école en janvier × 12,50 € (1 750,00 € pour 140 élèves). Elle sert
uniquement aux achats de l'école (papier de photocopieuse, crayons, livrets…).
Aujourd'hui ce montant est seulement affiché : rien ne permet d'y imputer des
dépenses ni de savoir ce qu'il en reste.

## Ce qu'on construit

Une page **Administratif**, distincte de tout le reste, réservée au
gestionnaire. Elle est accessible depuis une carte de l'accueil et depuis le
menu de navigation. Pour l'année choisie (l'année courante par défaut), elle réunit :

1. **Le budget** : « Budget administratif 2026 : 1 750,00 € · Dépensé : 237,60 €
   · Reste : 1 512,40 € ». Le budget est le montant `administratif` de la fiche
   de l'année (élèves de l'école × taux administratif), y compris quand le
   montant alloué est forcé. Si le nombre d'élèves de l'école n'est pas encore
   saisi, la page l'indique (« Budget non calculé : saisissez le nombre d'élèves
   de l'école dans Administration ») et la saisie reste possible.
2. **Le formulaire** : date, libellé, montant en euros, justificatif facultatif.
   Les règles sont celles de la saisie des professeurs : libellé de 200
   caractères au plus, montant strictement positif, justificatif pdf, jpg, jpeg,
   png, docx ou xlsx de 10 Mo au plus.
3. **La vue d'ensemble des dépenses administratives** de l'année : date,
   libellé, montant, lien vers le justificatif, avec **Modifier** et
   **Supprimer**, et le total en pied de tableau.

Un dépassement du budget est signalé (reste en négatif, message d'avertissement)
mais n'est pas bloqué, comme pour les professeurs.

```
Administratif                                   Année : [2026 ▾]
┌──────────────────────────────────────────────────────────────┐
│ Budget 1 750,00 € · Dépensé 237,60 € · Reste 1 512,40 €        │
└──────────────────────────────────────────────────────────────┘
Nouvelle dépense
  Date [__/__/____]  Libellé [_____________]  Montant [_____] €
  Justificatif (facultatif) [Choisir…]          [Enregistrer]

Dépenses administratives 2026
  Date        Libellé              Montant    Justificatif
  12/01/2026  Ramettes papier      152,40 €   facture.pdf   Modifier Supprimer
  03/02/2026  Crayons, livrets      85,20 €   —             Modifier Supprimer
  Total                            237,60 €
```

## Non-objectifs

- L'administratif n'apparaît pas dans la vue d'ensemble des professeurs, ni
  dans leurs soldes, ni dans la tranche 2 : son argent ne se mélange jamais à
  celui des professeurs.
- Pas de report d'une année sur l'autre (comme pour les professeurs).
- Pas d'accès pour les professeurs.

## Approches

- **A. Collection à part `depensesAdministratives`, routes
  `/api/administratif/...` (retenue).** Aucun calcul des professeurs ne peut
  la voir. Ce qui est commun avec la saisie des professeurs (lecture
  multipart, contrôles de date, libellé et montant, rangement du justificatif)
  est mis en commun et non recopié.
- B. Même collection `depenses` avec une marque « administratif ». Écartée :
  tous les calculs existants (soldes, synthèse, aperçu, reversement d'un
  professeur parti) devraient écarter ces dépenses, et un seul oubli
  les ferait entrer dans l'argent des professeurs.

## Décidé

- Données : `depensesAdministratives { _id, annee, date, libelle, montant
  (centimes), document }`, même forme qu'une dépense de professeur sans
  `professeurId`.
- Routes, toutes réservées au gestionnaire par le hook d'autorisation existant :
  `GET /api/administratif?annee=` (budget, dépensé, reste, liste),
  `POST /api/administratif/depenses`, `PUT` et `DELETE
  /api/administratif/depenses/:id`, `GET /api/administratif/depenses/:id/document`.
- Justificatifs rangés comme ceux des professeurs (dossier de l'année,
  nommés par l'identifiant de la dépense), donc couverts par la sauvegarde.

## Laissé au constructeur

- Le découpage exact du code mis en commun entre les deux saisies.
- La mise en page fine, avec les mg-components et les tokens `--mg-b-*` déjà
  utilisés.
