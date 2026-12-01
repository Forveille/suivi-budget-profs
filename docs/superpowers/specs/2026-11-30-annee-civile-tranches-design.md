# Année civile et dotation en deux tranches — conception

Date : 2026-11-30. Modifie la conception du 2026-11-27
(`2026-11-27-suivi-budget-profs-design.md`), qui reste valable pour tout ce
qui n'est pas repris ici : comptes, rôles, autorisation, documents, sauvegarde.

Les décisions marquées *(proposé)* sont des choix du concepteur, à corriger si
besoin. Les autres ont été tranchées par la commanditaire.

## Intention

La première version partait d'une **année scolaire** (`2026-2027`) et d'une
dotation **saisie à la main** pour chaque professeur. C'était une erreur de
cadrage. En réalité, l'école fonctionne :

- par **année civile**, de janvier à décembre ;
- avec une enveloppe d'école **calculée à partir du nombre d'élèves**, dont on
  retire une part administrative, puis qu'on répartit entre les professeurs
  **au prorata de leurs élèves** ;
- en **deux versements** : la tranche 1 (janvier à juillet, 75 %) et la
  tranche 2 (septembre à décembre, 25 %), répartie sur les effectifs de
  septembre.

L'outil doit refléter cette règle. Sinon, le gestionnaire refait le calcul dans
un tableur à côté, ce qui est un contre-objectif de la conception initiale.

## La règle de calcul

Exemple de référence. Les tests doivent le reproduire au centime près.

```
Élèves de l'école                 140
Montant alloué (calculé)          140 × 52,50 = 7 350,00   ← modifiable
Administratif                     140 × 12,50 = 1 750,00
À partager                        7 350 − 1 750 = 5 600,00
Enveloppe tranche 1 (75 %)        4 200,00
Enveloppe tranche 2 (25 %)        1 400,00

Tranche 1 (élèves de janvier)     A 25, B 25, C 25, D 25, E 40   (140)
                                  750 + 750 + 750 + 750 + 1 200 = 4 200,00

Tranche 2 (élèves de septembre)   A 23, B 27, C 29, D 25, E 40   (144)
                                  1 400 × 23/144 = 223,611… etc.
                                  partage exact : la somme fait 1 400,00
```

Formules, en centimes entiers :

```
montantAlloue    = montantAlloueForce ?? elevesEcole × tauxParEleve
administratif    = elevesEcole × tauxAdministratif
aPartager        = montantAlloue − administratif
enveloppe1       = arrondi(aPartager × partTranche1 / 100)
enveloppe2       = aPartager − enveloppe1
part1(prof)      = partage de enveloppe1 au prorata de elevesTranche1
part2(prof)      = partage de enveloppe2 au prorata de elevesTranche2
```

- **Taux par défaut** : 52,50 € par élève, dont 12,50 € d'administratif, et
  75 % pour la tranche 1.
- **Le montant alloué est calculé, mais peut être modifié.** Il est le seul
  montant qu'on peut forcer à la main. L'administratif reste
  `élèves × 12,50` ; c'est donc ce qui reste à partager qui change.
  Exemple : un montant alloué forcé à 7 500 € laisse 5 750 € à partager, soit
  4 312,50 € en tranche 1 et 1 437,50 € en tranche 2.
- **Le montant d'un professeur ne se modifie jamais à la main.** Il découle
  toujours des effectifs.
- **Partage exact au centime.** La somme des parts égale toujours l'enveloppe.
  *(proposé, méthode)* : méthode du plus fort reste. Chaque professeur reçoit la
  partie entière de sa part en centimes. Les centimes restants vont, un par un,
  aux plus forts restes. En cas d'égalité, l'ordre est stable (nom, prénom,
  identifiant) pour que deux affichages successifs donnent le même résultat.
- *(proposé)* `arrondi` arrondit au centime le plus proche, et la moitié vers
  le haut. La tranche 2 prend le complément, ce qui garde
  `enveloppe1 + enveloppe2 = aPartager` exactement.
- **L'administratif n'est versé à personne.** Il est seulement affiché, dans le
  détail du calcul de l'année.

## Ce qui change pour le professeur

- **Une seule enveloppe annuelle, versée en deux fois.** Son solde de l'année :

  ```
  dotation = part1 + part2 + report
  restant  = dotation − dépenses de l'année
  ```

  Une facture de mars et une facture d'octobre puisent dans la même enveloppe.
  Il n'y a pas de solde par tranche.
- **Avant septembre**, la tranche 2 n'est pas encore répartie : elle vaut 0 pour
  tout le monde. L'espace professeur affiche « Tranche 2 : en septembre ».
- **Report** : inchangé. À la clôture de décembre, le gestionnaire choisit pour
  chaque professeur si son restant passe sur l'année suivante. Le report reste
  calculé à la lecture et n'est jamais enregistré comme montant.

## Arrivées et départs en septembre

- **Un professeur qui arrive en septembre** n'a pas d'effectif en tranche 1. Il
  ne reçoit que la tranche 2.
- **Un professeur désactivé en septembre** garde sa tranche 1 et ne reçoit pas
  de tranche 2. L'enveloppe 2 est partagée entre les seuls professeurs actifs,
  selon leurs effectifs de septembre.
- **Écran de septembre avec aperçu** (décidé) : la liste des professeurs change
  rarement, donc une simple validation doit suffire. L'écran liste les
  professeurs actifs. Leurs effectifs de tranche 2 sont **préremplis avec ceux
  de la tranche 1** *(proposé)*, et un nouveau professeur a un effectif vide.
  L'aperçu du partage s'affiche en direct. On corrige si besoin, puis on valide.
- **Désactiver ou ajouter un professeur recalcule la tranche 2** (décidé).
  Désactiver un professeur retire sa tranche 2, que l'outil repartage
  automatiquement entre les autres. Un professeur ajouté reçoit un effectif, et
  le partage se refait.
- *(proposé)* Pour ne pas toucher aux années passées, la désactivation vide
  l'effectif de tranche 2 du professeur **sur l'année courante seulement**. Elle
  le note dans le journal avec le motif « désactivation ». Sa tranche 1 et ses
  années passées ne bougent pas. Réactiver un professeur ne lui rend pas sa
  tranche 2 d'office : il faut ressaisir son effectif. La désactivation affiche
  avant confirmation l'effet sur la tranche 2 (« sa tranche 2 de 223,61 € sera
  repartagée entre les 4 autres »). L'API refuse un effectif de tranche 2 pour
  un professeur désactivé.

## Le déroulé d'une année

1. **Décembre — créer l'année suivante** (l'écran de clôture, refondu). Le
   gestionnaire saisit :
   - le nombre d'élèves de l'école ;
   - le montant alloué, prérempli par le calcul et modifiable ;
   - pour chaque professeur actif, son nombre d'élèves de tranche 1 et son choix
     de report.

   L'écran montre en direct le partage qui en résulte : enveloppes, part de
   chacun, total. La validation crée l'année et fait d'elle l'année courante.
2. **Toute l'année** — le gestionnaire saisit les factures. L'année
   d'imputation est choisie à la saisie, comme aujourd'hui, et préremplie sur
   l'année courante.
3. **Septembre** — le gestionnaire ajoute ou désactive des professeurs, puis
   ouvre l'écran de la tranche 2. Il y trouve les effectifs préremplis et
   l'aperçu du partage, et valide. Les ajouts et désactivations faits ensuite,
   jusqu'en décembre, recalculent la tranche 2 (voir plus haut).
4. **Corrections à tout moment** : nombre d'élèves de l'école, montant alloué,
   effectifs de tranche 1 ou 2, sur l'année courante comme sur une année
   passée. Toute modification d'une valeur existante demande un **motif** et
   est journalisée, comme les modifications de dotation aujourd'hui. Tous les
   montants se recalculent.

## Cas précisés à la relecture

- **Fiche d'année incomplète** *(proposé)* : la fiche `annees` est créée à
  la première saisie, soit par l'écran de création d'année, soit par
  l'Administration pour la toute première année. Tant que le nombre d'élèves de
  l'école est vide, les montants s'affichent « à saisir », pas 0. La première
  saisie d'une valeur vide ne demande pas de motif ; seule la modification d'une
  valeur existante en demande un.
- **Revenir au montant calculé** *(proposé)* : un montant alloué forcé peut
  être remis à « calculé » (`null`), avec un motif journalisé. Tant qu'il est
  forcé, l'Administration l'indique clairement (« forcé, calcul : 7 350,00 »),
  pour qu'une correction du nombre d'élèves ne soit pas ignorée sans qu'on le
  voie.
- **« Tranche 2 : en septembre »** *(proposé)* : l'affichage dépend des
  données, pas de la date. Si aucun effectif de tranche 2 n'est saisi, le
  libellé est « en septembre » pour l'année courante et « non répartie » pour
  une année passée. Aucune saisie n'est refusée à cause de la date du jour.
- **Arrivée entre février et août** *(proposé)* : l'outil n'impose rien. Le
  gestionnaire peut donner un effectif de tranche 1 à ce professeur (avec un
  motif si des effectifs existent déjà), ce qui refait le partage de la tranche 1
  pour tous ; ou bien attendre septembre. Un effectif de tranche 1 reste
  modifiable pour un professeur désactivé, pour pouvoir corriger l'historique.
- **Créer l'année suivante** *(proposé)* : cette création n'exige pas que
  l'année courante soit complète. Elle est refusée seulement si l'année cible
  existe déjà.

## Contrôles et signalements

- **Somme des effectifs de tranche 1 ≠ élèves de l'école** *(proposé)* : on
  accepte, et le partage se fait sur la somme des effectifs saisis. L'outil
  affiche un avertissement visible (« 138 élèves répartis pour 140 dans
  l'école ») dans l'Administration et à la création de l'année. Refuser
  bloquerait une saisie partielle, alors que la règle n'impose pas l'égalité en
  tranche 2 (144 ≠ 140).
- **À partager négatif** (montant alloué forcé sous l'administratif) : refusé,
  avec un message clair.
- **Aucun effectif saisi pour une tranche** : l'enveloppe est affichée comme
  « non répartie », et la part de chacun vaut 0.
- Effectifs : entiers positifs ou nuls. Vide signifie « non saisi », ce qui
  revient à 0 pour le calcul.

## Approches envisagées

1. **Enregistrer les effectifs et recalculer les montants à chaque lecture —
   retenue** (par la commanditaire). L'outil enregistre le nombre d'élèves de
   l'école, le montant alloué forcé éventuel, les taux de l'année et les
   effectifs de chaque professeur. Tous les montants sont dérivés, comme le
   report l'est déjà. Une correction d'effectif répercute tout, et le total
   reste juste en permanence.
2. **Calculer une fois et enregistrer le montant de chaque professeur.**
   Écartée. Une correction d'effectif imposerait de relancer le partage de
   tous, et une retouche manuelle casserait l'égalité « somme des parts =
   enveloppe », qui a été choisie explicitement.

## Modèle de données

Les champs liés à l'année scolaire sont renommés *(proposé)* : un champ
`anneeScolaire` qui contient `"2027"` tromperait le prochain lecteur. Comme la
base est remise à zéro (voir plus bas), le renommage ne coûte rien côté
données.

### `annees` (nouvelle collection)

```
{ _id: "2027",                    // l'année civile, chaîne de 4 chiffres
  elevesEcole: 140,
  montantAlloueForce: null,       // centimes, ou null = calculé
  tauxParEleve: 5250,             // centimes
  tauxAdministratif: 1250,        // centimes
  partTranche1: 75,               // pourcentage entier
  modifications: [ { date, champ, ancienneValeur, nouvelleValeur, motif } ],
  creeLe }
```

*(proposé)* Les taux sont enregistrés avec chaque année, pour que l'historique
reste juste si l'école change un jour de règle. À la création d'une année, ils
sont recopiés de l'année précédente (ou pris par défaut pour la première). Ils
ne sont **pas** modifiables dans l'interface : seul le montant alloué l'est.

### `dotations` (modifiée)

```
{ _id, professeurId,
  annee: "2027",
  elevesTranche1: 25 | null,
  elevesTranche2: 23 | null,
  reportActif,
  modifications: [ ... ],
  creeLe }
```

`montantInitial` disparaît. Index unique sur `(professeurId, annee)`.

### `depenses`, `parametres`

`anneeScolaire` devient `annee` (`"2027"`), et `anneeScolaireCourante` devient
`anneeCourante`. Les justificatifs sont rangés sous `documents/2027/…`.

## Calculs : où ils vivent

- Un module de domaine pur, par exemple `src/domaine/repartition.js`. À partir
  de la fiche de l'année et des dotations de l'année, il rend les montants
  (alloué, administratif, à partager, enveloppes) et, pour chaque professeur,
  `part1` et `part2`. Il est testable sans base, et c'est là que vivent
  l'exemple de référence et les cas de bord (plus fort reste, égalités, zéro
  effectif, montant forcé).
- `calculerSoldes` reçoit les parts au lieu de `montantInitial` ; la mécanique
  du report ne change pas. Comme le partage dépend de **tous** les professeurs
  de l'année, la route qui calcule le solde d'un seul professeur (espace
  professeur) charge toutes les dotations des années concernées. Seuls les
  montants de ce professeur sortent de la route : jamais les effectifs ni les
  parts de ses collègues.
- *(proposé)* L'aperçu en direct de l'écran de création d'année appelle une
  route de calcul sans écriture (par exemple `POST /api/annees/apercu`). Le
  calcul n'existe ainsi qu'à un seul endroit, côté serveur, au lieu d'être
  dupliqué dans `public/js/calculs.js`.

## Écrans

- **Administration**, section « Dotations », qui devient « Année 2027 » :
  - en tête, le détail du calcul : élèves de l'école, montant alloué (calculé
    ou forcé, modifiable avec un motif), administratif, à partager,
    enveloppes 1 et 2 ;
  - un tableau des professeurs : élèves T1, élèves T2, report (case), part T1,
    part T2, dotation totale ;
  - une ligne de total, et l'avertissement d'écart d'effectifs.
- **Création de l'année suivante** (ex-« Clôture ») : voir le déroulé, étape 1.
- **Tranche 2 (septembre)** : la liste des professeurs actifs, avec leurs
  effectifs préremplis et modifiables, l'aperçu du partage (part de chacun et
  total égal à l'enveloppe 2) et un bouton de validation. Il passe par la même
  route d'aperçu sans écriture que la création d'année.
- **Vue d'ensemble** : les colonnes `Dotation initiale` deviennent `Tranche 1`
  et `Tranche 2` ; on garde `Report`, `Dotation`, `Dépensé` et `Restant`.
- **Espace professeur** : tranche 1, tranche 2 (ou « en septembre »), report,
  dotation, dépensé, restant. Il ne montre rien des chiffres de l'école.
- **Saisie de dépense** : le sélecteur d'année propose des années civiles.
- **Première configuration (amorçage)** : elle demande l'année civile
  courante (`2027`). Les élèves et les effectifs se saisissent ensuite dans
  l'Administration.
- Tous les libellés « année scolaire » deviennent « année ». Le README est mis
  à jour.

## Remise à zéro des données d'essai

La base ne contient que des essais : 3 professeurs, des dotations de 75 € et
55 €, et 2 factures de test. Il n'y aura **pas de conversion**. La
commanditaire a confirmé que ces essais peuvent être effacés.

- On **garde** les professeurs, leurs comptes de connexion et le compte du
  gestionnaire.
- On **efface** les dotations, les dépenses et l'année courante.
- On **déplace** les justificatifs dans un dossier de rebut. Ils ne sont pas
  détruits, conformément à la règle de l'outil.
- **Première année : 2026** (décidé par la commanditaire). L'outil ouvre 2026
  pour le seul mois de décembre : le gestionnaire y saisit les dernières
  factures et les dotations 2026 (élèves et effectifs, dans l'Administration).
  En décembre, il crée 2027 avec le nouvel écran et choisit le report de chaque
  professeur. C'est le premier usage réel de cet écran.
- *(proposé)* Un script ponctuel avec confirmation, par exemple
  `npm run passage-annee-civile -- 2026`, fait tout cela. Il demande d'abord de
  lancer `npm run sauvegarde`, puis enregistre l'année courante donnée. Il est
  nécessaire parce que l'amorçage ne se relance pas tant qu'un administrateur
  existe.

## Objectifs

- Reproduire exactement la règle de calcul ci-dessus, exemple de référence
  compris.
- Créer l'année suivante en décembre en une seule fois : élèves de l'école,
  montant alloué, effectifs T1 et choix de report.
- Saisir les effectifs de tranche 2 en septembre, professeurs actifs seulement.
- Garder un total des parts exactement égal à l'enveloppe, quelles que soient
  les corrections.

## Non-objectifs

- Modifier à la main le montant d'un professeur.
- Modifier les taux (52,50 €, 12,50 €, 75 %) depuis l'interface.
- Convertir les données d'essai existantes.
- Un solde ou un plafond par tranche : il y a une seule enveloppe annuelle.
- Des rappels automatiques (« saisir les effectifs de septembre »).

## Contre-objectifs

- **Un total des parts différent de l'enveloppe**, même d'un centime.
- **Un montant de professeur qui ne correspond pas à ses effectifs** sans
  qu'on puisse dire pourquoi : toute valeur modifiée doit rester tracée dans le
  journal, avec son motif.
- **Un professeur qui voit les effectifs ou les parts d'un collègue** par
  l'espace professeur.

## Laissé au constructeur

- Le découpage exact des routes et des modules, dans le respect des
  conventions actuelles du projet (domaine pur, dépôts, routes minces).
- La mise à jour des tests existants : beaucoup portent sur `2026-2027` et sur
  `montantInitial`.
- Les mises à jour de `docs/points-reportes.md` qui deviennent caduques.
- La présentation précise des tableaux, avec le design system MGDIS et les
  règles d'accessibilité déjà suivies par le projet.

## Ajout : le reste d'un professeur qui part rejoint la tranche 2

Décidé avec le gestionnaire le 30 novembre 2026.

- À la désactivation, le reste de l'année courante du professeur (tranche 1 −
  dépenses, sa tranche 2 étant retirée) est **reversé** : il s'ajoute
  aux 25 % de la tranche 2 et se partage entre les professeurs actifs, au
  prorata de leurs élèves de septembre.
- La désactivation marque la dotation de l'année courante (champ `parti`,
  journalisé avec le motif « désactivation »). Le montant reversé est
  **recalculé** à chaque lecture (tranche 1 − dépenses de l'année) : il suit les
  effectifs de tranche 1 corrigés après le départ. Aucune facture n'arrive
  après un départ (confirmé par le gestionnaire le 1er décembre 2026).
- Un reste négatif ne retire rien à la tranche 2 : rien n'est reversé.
- Le professeur parti finit l'année à 0 € : sa dotation ne compte que ce qu'il a
  gardé (tranche 1 − reversé), si bien que le total des dotations reste égal à
  l'argent à partager. Affichage : « 600,00 € (1 200,00 € dont 600,00 €
  reversés à la tranche 2) ».
- Seule l'année courante est concernée ; les années passées ne bougent pas.
- Réactivé, le professeur retrouve son reste (`parti` vidé, journalisé).
- Affichage : « 1 400,00 € + 150,00 € reversés par Paul Durand » partout où
  l'enveloppe de la tranche 2 est montrée ; la confirmation de désactivation
  annonce le montant reversé.

Approches écartées : figer le montant à la désactivation (première version,
30 novembre). Un montant figé devenait faux dès qu'un effectif de tranche 1
changeait, et un professeur désactivé avant l'existence du reversement n'en avait
aucun.

## Ajout : plus aucun report

Décidé avec le gestionnaire le 30 novembre 2026. Remplace tout ce qui précède
sur le report.

- Chaque année est indépendante : le restant d'une année ne passe jamais sur la
  suivante. `dotation = part1 + part2`, `restant = dotation − dépenses − reversé`.
- La case « Report » disparaît de l'administration et de l'écran de création de
  l'année suivante ; cet écran ne montre plus les restants de l'année close.
- L'API refuse `reportActif` (400, « chaque année est indépendante ») ; les
  champs `reportActif` déjà stockés sont ignorés.
- Il n'y a pas de facture après le départ d'un professeur : le montant reversé
  reste donc celui calculé à la désactivation.
