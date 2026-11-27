# Suivi des dotations des professeurs — conception

Date : 2026-11-27

## Intention

Une école attribue en début d'année scolaire une dotation (une somme d'argent) à
chaque professeur. Les professeurs engagent des dépenses au fil de l'année et
rapportent les factures. Aujourd'hui, le suivi de « qui a dépensé combien, et
combien il lui reste » n'a pas d'outil dédié.

Cet outil est un site web qui tourne en local sur le poste d'une seule personne,
le gestionnaire. Il lui permet de saisir chaque facture avec son justificatif, de
voir instantanément le solde restant du professeur concerné, et d'avoir à tout
moment une vue d'ensemble de la consommation des dotations.

### Pourquoi

Parce que c'est un vrai usage, dans une vraie école, dès maintenant. L'outil doit
être fiable sur deux points en particulier : le solde affiché doit être juste, et
les justificatifs ne doivent pas se perdre — ce sont les deux choses pour
lesquelles il existe.

## Objectifs

- Gérer la liste des professeurs (ajouter, modifier, désactiver).
- Attribuer à chaque professeur une dotation pour une année scolaire donnée.
- Saisir une dépense : année scolaire d'imputation, professeur, date, libellé,
  montant, document justificatif.
- Afficher le solde restant du professeur sélectionné **avant** la validation, puis
  le solde mis à jour après.
- Offrir une vue d'ensemble : tous les professeurs, leur dotation, le total
  dépensé, le solde restant, et le détail des dépenses avec accès aux documents.
- Corriger ou supprimer une dépense saisie par erreur, avec recalcul automatique.
- Passer d'une année scolaire à la suivante : nouvelles dotations saisies, reliquat
  reporté ou perdu **au choix, professeur par professeur**.
- Conserver et pouvoir consulter l'historique des années passées, et pouvoir y
  revenir pour une facture arrivée en retard.
- Permettre la reprise des dépenses de l'année en cours déjà engagées avant la mise
  en service.

## Non-objectifs

Ces points sont hors périmètre. Ils ne sont pas interdits pour toujours, ils ne
sont simplement pas construits ici.

- Authentification, comptes, gestion de droits. Un seul usager, sur son poste.
- Accès depuis un autre poste, hébergement distant, mise en ligne.
- Workflow de validation : pas de demande du professeur, pas d'approbation.
- Saisie par les professeurs eux-mêmes.
- Comptabilité : pas de TVA, pas de rapprochement bancaire, pas d'export comptable.
- Visualisation, annotation ou édition des documents dans l'outil (on les ouvre
  avec le logiciel du poste).
- Notifications, courriels, alertes automatiques.
- Import en masse depuis un tableur. La reprise de l'existant se fait par ressaisie
  manuelle (voir « Amorçage »).

## Contre-objectifs

Ce qui ferait de cet outil un échec, même s'il fonctionne techniquement.

- **Un solde faux.** Un solde qui ne correspond pas exactement à la liste des
  dépenses affichée en dessous détruit la confiance dans l'outil entier.
- **Un document perdu ou introuvable.** Un justificatif qu'on ne retrouve plus, ou
  dont on ne sait plus à quelle dépense il correspond.
- **Une année passée effacée ou inconsultable.**
- **Un outil trop rigide**, qui obligerait à tenir un tableur à côté pour les cas
  qu'il refuse de gérer. D'où le choix d'autoriser le dépassement de dotation, la
  correction des saisies et l'imputation sur une année passée.

## Contraintes

- **Poste** : Windows 11, sans droits administrateur. Les installations système
  (winget, MSI) sont bloquées par la politique du poste ; tout doit s'installer au
  niveau utilisateur ou tourner en conteneur.
- **Déjà présent et vérifié** : Node 22.23.1, npm 10.9.8, Docker 29.6.1 avec le
  démon en marche. MongoDB n'est **pas** installé sur le poste.
- **Front** : page statique habillée par le design system MGDIS
  (`@mgdis/mg-components` 6.33.0, `@mgdis/styles` 2.25.0, `@mgdis/img` 3.0.1,
  versions publiées vérifiées), sans framework ni étape de build, conformément à la
  stratégie front MGDIS pour les outils internes.
- **Réseau** : l'outil n'écoute que sur `127.0.0.1`. Le navigateur, lui, doit
  pouvoir joindre jsdelivr pour charger le design system.
- **Emplacement du code** : `C:\Users\forveille-l\datas\suivi-budget-profs`.
- **Langue** : toute l'interface est en français.

## Approches envisagées

Trois façons de construire ont été comparées.

### 1. Serveur Node + MongoDB en conteneur, front en page statique MGDIS — **retenue**

Un serveur Node (Fastify) sert les pages statiques et une API JSON. MongoDB tourne
dans un conteneur Docker lancé par `docker compose up -d`. Les pièces jointes sont
écrites dans un dossier `documents/` à côté de l'application, et la base ne stocke
que leur référence.

*Pour* : rien à installer sur le poste hormis les paquets npm ; le code source
reste modifiable sans reconstruction ; les documents sont de vrais fichiers,
sauvegardables par simple copie ; le design system donne une interface familière
sans travail de charte graphique.

*Contre* : il faut que Docker Desktop soit lancé pour que la base réponde.

### 2. Tout dans Docker Compose (application + base)

*Pour* : une seule commande démarre tout, aucune dépendance au Node du poste.

*Contre* : chaque retouche de code impose de reconstruire l'image ; les documents
et la base vivent dans des volumes, ce qui complique sauvegarde et récupération.
Pour un outil que son auteur est seul à faire tourner, c'est de la plomberie sans
contrepartie.

### 3. Node + SQLite au lieu de MongoDB

*Pour* : zéro dépendance externe, la base est un fichier qu'on copie sur une clé.

*Contre* : MongoDB a été demandé explicitement, et c'est un choix défendable ici —
l'historique des dépenses et les dotations par année se modélisent naturellement en
documents, et c'est la base utilisée chez MGDIS. Cette approche reste le repli si
Docker s'avère pénible à l'usage.

**Décision** : approche 1, choisie par le commanditaire.

## Décisions prises

Ceux marqués *(proposé)* sont des choix du concepteur, à corriger si besoin ; les
autres ont été tranchés par le commanditaire.

### Fonctionnement

- **L'année scolaire d'imputation est choisie à la saisie.** Le formulaire de
  dépense porte un sélecteur d'année, pré-rempli sur l'année courante. La date de
  la facture est une information distincte, qui ne détermine rien. C'est ce qui
  permet de rattraper une facture arrivée en retard.
- **Une année passée n'est pas gelée.** On peut y ajouter, modifier ou supprimer
  une dépense. La vue d'ensemble d'une année passée reste donc modifiable, avec un
  bandeau rappelant qu'on ne travaille pas sur l'année courante. *(proposé)*
- **Le report est une valeur calculée, pas figée.** À la clôture, on enregistre un
  choix (`reportActif` : oui / non), pas un montant. Le report vaut alors, à tout
  instant, le restant réel de l'année précédente. Corriger une année passée met
  donc automatiquement à jour la dotation de l'année suivante, en cascade si
  plusieurs reports s'enchaînent. *(proposé)* C'est la seule façon de concilier
  « on peut corriger le passé » et le contre-objectif « un solde faux », sans
  réclamer au gestionnaire de rattraper les reports à la main.
- **Le dépassement de dotation est autorisé**, mais signalé visuellement. Bloquer
  la saisie pousserait à tenir le suivi ailleurs. *(proposé)*
- **La dotation est modifiable en cours d'année** (rallonge, ajustement), avec une
  trace horodatée du changement et un motif.
- **Les dépenses sont modifiables et supprimables**, le solde se recalcule.
- **Le solde n'est jamais stocké**, il est toujours recalculé à partir de la
  dotation, du report et des dépenses.
- **Les montants sont stockés en centimes, en entiers.** *(proposé)* Les nombres à
  virgule flottante produisent des écarts d'un centime sur les additions ; c'est
  exactement le genre de faux solde qui ruine la confiance.
- **Le justificatif est facultatif** à la saisie, mais son absence est signalée
  dans la vue d'ensemble pour qu'on puisse la rattraper. *(proposé)* C'est aussi ce
  qui rend possible la reprise de l'existant.
- **Un professeur sans dotation sur l'année sélectionnée reste saisissable** : la
  dotation est traitée comme nulle, un avertissement invite à la définir en
  administration. *(proposé)* Interdire la saisie reviendrait à perdre la facture.
- **Un professeur désactivé** disparaît du sélecteur de saisie, mais reste présent
  dans la vue d'ensemble de toute année où il porte une dotation ou une dépense, et
  compte dans les totaux de cette année. *(proposé)*

### Documents

- **Les documents sont des fichiers sur disque**, pas dans la base (demandé). La
  base stocke le chemin, le nom d'origine, la taille et le type.
- **Aucun fichier n'est jamais détruit.** *(proposé — remplace la suppression
  définitive envisagée au premier jet.)* Supprimer une dépense, ou remplacer son
  justificatif, déplace le fichier dans `documents/<annee>/supprimes/` en le
  préfixant d'un horodatage. La suppression d'une dépense reste confirmée
  explicitement et disparaît bien de l'interface ; seul le fichier survit, sur
  disque, pour le jour où on en aura besoin. C'est la réponse directe au
  contre-objectif « un document perdu ».

### Sauvegarde

- **Sauvegarder et restituer sont deux scripts**, `npm run sauvegarde` et
  `npm run restitution`, le second testé de bout en bout. *(proposé)* Une
  sauvegarde qu'on n'a jamais su relire ne protège de rien.
- **L'archive est écrite hors du dossier de l'application**, dans un emplacement
  configurable (`SAUVEGARDE_DIR`), car une sauvegarde rangée à côté de ce qu'elle
  protège disparaît avec lui. *(proposé)*

## Modèle de données

Base MongoDB `suivi-budget-profs`. Quatre collections.

### `professeurs`

```
{ _id, nom, prenom, actif: true, creeLe, modifieLe }
```

Un professeur désactivé n'apparaît plus dans la liste de saisie, mais ses dépenses
et dotations passées restent consultables. On ne supprime jamais un professeur.

### `dotations`

Une dotation par professeur **et par année scolaire**.

```
{ _id, professeurId, anneeScolaire: "2026-2027",
  montantInitial,   // en centimes
  reportActif,      // booléen : le restant de l'année précédente est-il reporté ?
  modifications: [ { date, champ, ancienneValeur, nouvelleValeur, motif } ],
  creeLe, modifieLe }
```

Index unique sur `(professeurId, anneeScolaire)`.

`reportActif` est faux pour la première année saisie. `modifications` trace aussi
bien les changements de `montantInitial` que ceux de `reportActif`.

### `depenses`

```
{ _id, professeurId,
  anneeScolaire,  // année d'imputation, choisie à la saisie
  date,           // date de la facture, purement informative
  libelle,
  montant,        // en centimes, strictement positif
  document: { nomOrigine, cheminRelatif, taille, typeMime } | null,
  creeLe, modifieLe }
```

Index sur `(anneeScolaire, professeurId)`.

### `parametres`

```
{ _id: "config", anneeScolaireCourante: "2026-2027" }
```

L'année courante sert de valeur par défaut dans les sélecteurs. Elle ne restreint
jamais ce qu'on peut consulter ou modifier.

### Calcul du solde

Pour un professeur et une année, de façon récursive :

```
report(prof, annee)  = reportActif ? restant(prof, annéePrécédente) : 0
                       (0 si aucune dotation sur l'année précédente)
dotation(prof, annee) = montantInitial + report(prof, annee)
depense(prof, annee)  = somme des dépenses de ce professeur sur cette année
restant(prof, annee)  = dotation - depense
```

La récursion s'arrête à la première année sans `reportActif`. Aucune de ces valeurs
n'est stockée. La fonction est pure : elle prend les dotations et les dépenses d'un
professeur et rend ses soldes année par année, ce qui la rend testable sans base.

## Stockage des documents

- Dossier `documents/<anneeScolaire>/` à la racine de l'application.
- Nom de fichier : `<idDepense>-<nom-origine-assaini>.<extension>`. Préfixer par
  l'identifiant de la dépense garantit l'unicité et rend le rattachement évident
  même en regardant le dossier à la main.
- Fichiers écartés (dépense supprimée, justificatif remplacé) :
  `documents/<anneeScolaire>/supprimes/<horodatage>-<nom d'origine du fichier>`.
  Le préfixe horodaté permet plusieurs fichiers écartés pour une même dépense.
- Le nom d'origine est conservé en base et c'est celui qui est proposé au
  téléchargement.
- Types acceptés : PDF, JPEG, PNG, et les formats bureautiques courants (`.docx`,
  `.xlsx`). Taille maximale : 10 Mo. *(proposé)*
- Le nom de fichier fourni par l'usager est assaini avant écriture (pas de
  séparateur de chemin, pas de `..`), et le fichier n'est jamais servi par un
  chemin construit depuis la requête : on passe par l'identifiant de la dépense.
- Changer l'année d'imputation d'une dépense déplace son fichier dans le dossier de
  la nouvelle année.

## Amorçage

Au tout premier lancement, la base est vide : ni année courante, ni professeurs, ni
dotations. L'outil ouvre alors un écran d'amorçage qui demande l'année scolaire de
démarrage (pré-remplie d'après la date du jour, bascule au 1er août) puis bascule
vers l'administration pour saisir les professeurs et leurs dotations.

La mise en service se fait **en cours d'année 2026-2027**, avec des dépenses déjà
engagées depuis septembre et suivies jusqu'ici ailleurs. Elles seront ressaisies à
la main dans le formulaire de dépense ordinaire : c'est précisément ce que
permettent le justificatif facultatif et le sélecteur d'année. Aucun écran d'import
n'est construit — pour quelques dizaines de lignes saisies une seule fois, il
coûterait plus cher qu'il ne rapporte. Le formulaire reste sur le même professeur
après validation pour enchaîner les saisies rapidement.

## Écrans

Cinq pages, servies par le serveur local. Navigation commune en haut de chaque
page, rappelant l'année scolaire courante.

### 1. Accueil

Trois accès : *Saisir une dépense*, *Vue d'ensemble*, *Administration*. Un bandeau
rappelle l'année scolaire courante et le total restant toutes dotations confondues.

### 2. Saisie d'une dépense — l'écran principal

```
 Saisir une dépense

 Année d'imputation  [ 2026-2027 v ]
 Professeur          [ Claire Martin v ]

 +--------------------------------------------------------+
 |  Dotation        542,30   (500,00 + 42,30 reportés)     |
 |  Déjà dépensé    317,45                                 |
 |  Restant         224,85                                 |
 +--------------------------------------------------------+

 Date de la facture   [ 27/11/2026 ]
 Libellé              [ Manuels de géographie           ]
 Montant              [      48,90 ] EUR
 Justificatif         [ Choisir un fichier ]  facture-lib.pdf

                                  [ Annuler ]  [ Valider ]
```

L'encart de solde apparaît dès qu'un professeur est choisi, et se met à jour si on
change l'année. Si le montant saisi dépasse le restant, un message d'avertissement
s'affiche sans bloquer la validation. Si le professeur n'a pas de dotation sur
l'année choisie, l'encart le dit et renvoie vers l'administration. Après
validation : confirmation, nouveau solde affiché, formulaire réinitialisé sur le
même professeur et la même année.

### 3. Vue d'ensemble

```
 Vue d'ensemble                      Année [ 2026-2027 v ]

 Professeur        Dotation    Dépensé    Restant
 -------------------------------------------------
 Claire Martin       542,30     317,45     224,85   >
 Ahmed Benali        500,00     512,00     -12,00   >
 Sophie Leroy        350,00      89,00     261,00   >
 -------------------------------------------------
 Total             1 392,30     918,45     473,85

 v Claire Martin      dotation 500,00 + 42,30 reportés de 2025-2026
   12/09/2026  Manuels de géographie       48,90  [doc]  modifier  supprimer
   03/10/2026  Fournitures atelier        122,00  [doc]  modifier  supprimer
   15/11/2026  Sortie musée               146,55  (aucun justificatif)
```

Un solde négatif est affiché en rouge. L'absence de justificatif est signalée. Le
lien `[doc]` télécharge le fichier. Le sélecteur d'année permet de consulter et de
corriger n'importe quelle année ; lorsqu'il ne pointe pas sur l'année courante, un
bandeau le rappelle. Quand une correction modifie le report d'une année suivante,
l'outil l'indique explicitement après l'enregistrement.

### 4. Administration

Trois blocs sur la même page :

- **Professeurs** : tableau avec ajout, modification du nom, activation /
  désactivation.
- **Dotations** : pour l'année sélectionnée, chaque professeur actif avec son
  montant attribué, modifiable (motif demandé), et l'état du report.
- **Nouvelle année scolaire** : ouvre l'écran de clôture.

### 5. Clôture d'année scolaire

```
 Passage à l'année 2027-2028

 Professeur       Restant 2026-2027   Nouvelle dotation   Reporter le restant
 ----------------------------------------------------------------------------
 Claire Martin          224,85         [    500,00 ]            [x]
 Ahmed Benali           -12,00         [    500,00 ]            [ ]
 Sophie Leroy           261,00         [    350,00 ]            [ ]

          Nouvelle dotation totale de Claire Martin : 724,85 EUR

                                       [ Annuler ]  [ Créer l'année ]
```

Un montant et une case à cocher indépendante par professeur actif. Le montant est
pré-rempli avec le `montantInitial` de l'année précédente. Case cochée :
`reportActif` est vrai, et la dotation suivra le restant réel de l'année précédente
même s'il évolue plus tard. Case décochée : le reliquat est perdu. Un restant
négatif peut lui aussi être reporté, auquel cas la nouvelle dotation démarre
amputée du dépassement.

À la validation : les dotations de la nouvelle année sont créées,
`anneeScolaireCourante` bascule. L'opération est confirmée avant exécution et
refusée si l'année cible a déjà des dotations. L'année précédente reste pleinement
accessible.

## Architecture technique

### Serveur

- **Fastify**, avec `@fastify/static` pour les pages et `@fastify/multipart` pour
  le téléversement.
- **Driver `mongodb` officiel**, sans Mongoose : le modèle est petit et stable, un
  ODM n'apporterait ici que de l'indirection.
- Écoute sur `127.0.0.1:3000`.
- Organisation en couches : routes → domaine (calcul de solde et de report,
  clôture, règles de validation) → accès base. La logique de calcul reste pure et
  testable sans base.
- Si MongoDB ne répond pas, le serveur démarre quand même et les pages affichent un
  message expliquant qu'il faut lancer Docker Desktop puis `docker compose up -d`,
  plutôt qu'une erreur brute.

### Base

- MongoDB 7 via `docker-compose.yml`, volume nommé pour la persistance, port
  `27017` publié sur la boucle locale uniquement.
- Création des index au démarrage de l'application.

### API JSON

Sous `/api`, en français, verbes HTTP standards :

- `GET|POST /professeurs`, `PUT /professeurs/:id`
- `GET /dotations?annee=`, `PUT /dotations/:professeurId?annee=`
- `GET /depenses?annee=&professeurId=`, `POST /depenses` (multipart),
  `PUT /depenses/:id`, `DELETE /depenses/:id`
- `GET /depenses/:id/document`
- `GET /synthese?annee=` — l'agrégat qui alimente la vue d'ensemble
- `GET /annees` — les années connues, pour les sélecteurs
- `GET|PUT /parametres`, `POST /annees/cloture`

Les erreurs renvoient un code HTTP juste et un corps `{ message, details }`
exploitable directement par l'interface.

### Front

- Pages HTML statiques, JavaScript natif, aucun build.
- Composants `mg-*` du design system MGDIS pour tous les contrôles (`mg-table`,
  `mg-form`, `mg-input-select`, `mg-input-numeric`, `mg-input-date`,
  `mg-input-file`, `mg-input-checkbox`, `mg-button`, `mg-message`, `mg-modal`,
  `mg-details`) ; `mg-form` pour les formulaires, jamais un `<form>` natif ;
  couleurs, espacements et typo pris dans les tokens `--mg-b-*`, aucune valeur en
  dur.
- Thème clair uniquement.
- `lang="fr"`, titres hiérarchisés, un label sur chaque champ (RGAA AA).

### Tests

Proportionnés à l'enjeu, pas exhaustifs :

- **Unitaires** sur le domaine : calcul de solde et de report (y compris reports
  enchaînés sur trois années, report d'un restant négatif, année sans dotation),
  arithmétique en centimes, règles de clôture, assainissement des noms de fichiers.
- **Intégration** sur les routes de l'API contre une base de test jetable, couvrant
  le cycle complet d'une dépense (création avec document, modification, changement
  d'année d'imputation, suppression), la clôture, et la répercussion d'une
  correction sur le report de l'année suivante.
- **Restitution** : un test vérifie qu'une sauvegarde se relit.

### Sauvegarde

- `npm run sauvegarde` : archive datée contenant un `mongodump` (exécuté dans le
  conteneur, puisque les outils Mongo ne sont pas installés sur le poste) et une
  copie du dossier `documents/`, écrite dans `SAUVEGARDE_DIR`.
- `npm run restitution <archive>` : restaure base et documents depuis une archive.

### Démarrage

```
docker compose up -d      # la base
npm install
npm start                 # puis http://localhost:3000
```

Un `README.md` reprend ces étapes, explique où sont les documents, comment faire
une sauvegarde et comment la restituer.

## Laissé au constructeur

- Le découpage exact en fichiers et modules.
- Le nommage précis des champs internes non cités ici.
- La formulation des messages d'erreur et de confirmation.
- Les détails de mise en page à l'intérieur de chaque écran, tant que les
  composants du design system sont utilisés.
- La stratégie précise d'isolation de la base de test.
- Le format d'archive de sauvegarde.
