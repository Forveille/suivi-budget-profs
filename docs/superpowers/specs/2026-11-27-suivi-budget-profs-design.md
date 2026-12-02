# Suivi des dotations des professeurs — conception

Date : 2026-11-27 (révisée le 2026-11-27 : ouverture aux professeurs en consultation)

## Intention

Une école attribue en début d'année scolaire une dotation (une somme d'argent) à
chaque professeur. Les professeurs engagent des dépenses au fil de l'année et
rapportent les factures. Aujourd'hui, le suivi de « qui a dépensé combien, et
combien il lui reste » n'a pas d'outil dédié.

Cet outil est un site web avec deux usages très différents :

- **Le gestionnaire** saisit chaque facture avec son justificatif, voit
  instantanément le solde restant du professeur concerné, dispose d'une vue
  d'ensemble, et gère les professeurs, les dotations et le passage d'une année à
  l'autre. Il est seul à saisir.
- **Chaque professeur** se connecte pour consulter **son** solde et **ses**
  dépenses, justificatifs compris. En lecture seule : il ne saisit rien, ne
  modifie rien, et ne voit rien de ses collègues.

### Pourquoi

Parce que c'est un vrai usage, dans une vraie école, dès maintenant. L'outil doit
être fiable sur trois points : le solde affiché doit être juste, les justificatifs
ne doivent pas se perdre, et un professeur ne doit jamais voir le budget d'un
autre. Ouvrir la consultation aux professeurs supprime la moitié des sollicitations
du gestionnaire — « il me reste combien ? » — qui sont la raison d'être de l'outil
autant que le suivi lui-même.

## Objectifs

- Gérer la liste des professeurs (ajouter, modifier, désactiver).
- Donner un compte à un professeur, réinitialiser son mot de passe, le désactiver.
- Attribuer à chaque professeur une dotation pour une année scolaire donnée.
- Professeur - Saisir une dépense : année scolaire d'imputation, professeur, date, libellé,
  montant, document justificatif. **Réservé au gestionnaire.**
- Afficher le solde restant du professeur sélectionné **avant** la validation, puis
  le solde mis à jour après.
- Offrir au gestionnaire une vue d'ensemble : tous les professeurs, leur dotation,
  le total dépensé, le solde restant, le détail des dépenses et les documents.
- Offrir à chaque professeur connecté un espace personnel en lecture seule : sa
  dotation, son restant, la liste de ses dépenses et ses justificatifs, pour
  l'année en cours comme pour les années passées.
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

- **Saisie par les professeurs.** Ils consultent, point.
- **Workflow de validation** : il n'y en a pas besoin, puisque seul le gestionnaire
  saisit.
- **Mise en service réseau.** Cette version tourne sur le poste du gestionnaire, qui
  est seul à s'en servir pour l'instant ; les comptes et les rôles sont construits
  maintenant pour que l'ouverture aux professeurs soit une mise en service, pas une
  réécriture. HTTPS, nom de machine stable, sauvegarde automatisée et durcissement
  réseau sont le sujet de cette mise en service, pas de ce document.
- Connexion par les comptes de l'école (Microsoft 365) ou par lien envoyé par
  courriel : les comptes sont créés et remis à la main par le gestionnaire.
- Plusieurs gestionnaires. Il y a un seul rôle d'administration, et pour l'instant
  une seule personne qui le porte.
- Comptabilité : pas de TVA, pas de rapprochement bancaire, pas d'export comptable.
- Visualisation, annotation ou édition des documents dans l'outil.
- Notifications, courriels, alertes automatiques.
- Import en masse depuis un tableur.

## Contre-objectifs

Ce qui ferait de cet outil un échec, même s'il fonctionne techniquement.

- **Un solde faux.** Un solde qui ne correspond pas exactement à la liste des
  dépenses affichée en dessous détruit la confiance dans l'outil entier.
- **Un professeur qui voit le budget d'un autre.** Une fuite d'un espace personnel
  vers un autre, par l'interface ou par l'API, est le défaut qui fermerait
  l'outil du jour au lendemain.
- **Un document perdu ou introuvable.**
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
  versions publiées vérifiées), sans framework ni étape de build.
- **Réseau** : l'outil n'écoute que sur `127.0.0.1`. Le navigateur, lui, doit
  pouvoir joindre jsdelivr pour charger le design system.
- **Emplacement du code** : `C:\Users\forveille-l\datas\suivi-budget-profs`.
- **Langue** : toute l'interface est en français.
- **Aucune dépendance de chiffrement externe** : le hachage des mots de passe
  s'appuie sur `node:crypto` (`scrypt`), disponible en standard.

## Approches envisagées

Trois façons de construire ont été comparées.

### 1. Serveur Node + MongoDB en conteneur, front en page statique MGDIS — **retenue**

Un serveur Fastify sert les pages statiques et une API JSON, avec sessions en
base. MongoDB tourne dans un conteneur Docker lancé par `docker compose up -d`.
Les pièces jointes sont écrites dans un dossier `documents/` à côté de
l'application, et la base ne stocke que leur référence.

*Pour* : rien à installer sur le poste hormis les paquets npm ; le code source
reste modifiable sans reconstruction ; les documents sont de vrais fichiers,
sauvegardables par simple copie ; le design system donne une interface familière
sans travail de charte graphique ; l'ajout des comptes ne change pas
l'architecture, seulement une couche de garde devant les routes.

*Contre* : il faut que Docker Desktop soit lancé pour que la base réponde.

### 2. Tout dans Docker Compose (application + base)

*Pour* : une seule commande démarre tout ; et le jour où l'outil passe sur le
réseau de l'école, c'est l'approche qui s'y prête le mieux.

*Contre* : chaque retouche de code impose de reconstruire l'image ; les documents
et la base vivent dans des volumes, ce qui complique sauvegarde et récupération.
Tant que le gestionnaire est seul à s'en servir sur son poste, c'est de la
plomberie sans contrepartie. **À reconsidérer au moment de la mise en service
réseau.**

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

### Comptes et rôles

- **Deux rôles seulement** : `administrateur` (le gestionnaire) et `professeur`.
- **Le gestionnaire est seul à écrire.** Toute route qui crée, modifie ou supprime
  quoi que ce soit exige le rôle `administrateur`. Un professeur n'a accès qu'à des
  lectures, et uniquement sur ses propres données.
- **Les comptes sont créés par le gestionnaire** depuis l'administration :
  identifiant et mot de passe initial, remis de la main à la main. Le professeur
  doit changer ce mot de passe à sa première connexion.
- **Un professeur peut exister sans compte.** Le compte est un ajout, pas un
  prérequis : la gestion du budget fonctionne pour un professeur qui ne se
  connectera jamais. *(proposé)*
- **Identifiant proposé par défaut : `prenom.nom`** sans accents, modifiable par
  le gestionnaire. *(proposé)*
- **Mot de passe : douze caractères minimum**, haché par `scrypt` avec un sel
  aléatoire par compte. Jamais journalisé, jamais renvoyé par l'API, jamais
  stocké en clair — y compris le mot de passe initial, qui n'est affiché qu'une
  fois, à sa création. *(proposé)*
- **Après cinq échecs de connexion**, le compte est bloqué quinze minutes.
  *(proposé)* Sur un poste local le risque est faible ; sur le réseau de l'école il
  ne le sera plus, et ce verrou doit exister avant ce jour-là, pas après.
- **Session par cookie signé**, `HttpOnly` et `SameSite=Lax`, adossée à une
  collection `sessions` en base avec expiration automatique au bout de douze
  heures. Stocker la session en base plutôt que dans le cookie permet de couper un
  accès immédiatement en désactivant un compte. *(proposé)*
- **Désactiver un professeur désactive son compte.** *(proposé)*

### Fonctionnement du budget

- **L'année scolaire d'imputation est choisie à la saisie.** Le formulaire de
  dépense porte un sélecteur d'année, pré-rempli sur l'année courante. La date de
  la facture est une information distincte, qui ne détermine rien. C'est ce qui
  permet de rattraper une facture arrivée en retard.
- **Une année passée n'est pas gelée.** On peut y ajouter, modifier ou supprimer
  une dépense. *(proposé)*
- **Le report est une valeur calculée, pas figée.** À la clôture, on enregistre un
  choix (`reportActif` : oui / non), pas un montant. Le report vaut alors, à tout
  instant, le restant réel de l'année précédente. Corriger une année passée met
  donc automatiquement à jour la dotation de l'année suivante, en cascade si
  plusieurs reports s'enchaînent. *(proposé)*
- **Le dépassement de dotation est autorisé**, mais signalé visuellement.
  *(proposé)*
- **La dotation est modifiable en cours d'année**, avec une trace horodatée du
  changement et un motif.
- **Les dépenses sont modifiables et supprimables**, le solde se recalcule.
- **Le solde n'est jamais stocké**, il est toujours recalculé à partir de la
  dotation, du report et des dépenses.
- **Les montants sont stockés en centimes, en entiers.** *(proposé)*
- **Le justificatif est facultatif** à la saisie, mais son absence est signalée
  dans la vue d'ensemble. *(proposé)*
- **Un professeur sans dotation sur l'année sélectionnée reste saisissable** : la
  dotation est traitée comme nulle, un avertissement invite à la définir.
  *(proposé)*
- **Un professeur désactivé** disparaît du sélecteur de saisie, mais reste présent
  dans la vue d'ensemble de toute année où il porte une dotation ou une dépense.
  *(proposé)*

### Documents

- **Les documents sont des fichiers sur disque**, pas dans la base (demandé).
- **Aucun fichier n'est jamais détruit.** *(proposé)* Supprimer une dépense, ou
  remplacer son justificatif, déplace le fichier dans
  `documents/<annee>/supprimes/` en le préfixant d'un horodatage.
- **Le téléchargement d'un justificatif est soumis aux mêmes droits que le reste** :
  le gestionnaire accède à tout, un professeur uniquement aux siens.

### Sauvegarde

- **Sauvegarder et restituer sont deux scripts**, `npm run sauvegarde` et
  `npm run restitution`, le second testé de bout en bout. *(proposé)*
- **L'archive est écrite hors du dossier de l'application**, dans un emplacement
  configurable (`SAUVEGARDE_DIR`). *(proposé)*

## Modèle de données

Base MongoDB `suivi-budget-profs`. Six collections.

### `professeurs`

```
{ _id, nom, prenom, actif: true, creeLe, modifieLe }
```

Un professeur désactivé n'apparaît plus dans la liste de saisie, mais ses dépenses
et dotations passées restent consultables. On ne supprime jamais un professeur.

### `comptes`

```
{ _id, identifiant,               // unique, insensible à la casse
  motDePasseHache, sel,
  role,                           // 'administrateur' | 'professeur'
  professeurId,                   // null pour l'administrateur
  doitChangerMotDePasse,          // vrai tant que le mot de passe initial n'a pas été changé
  actif,
  echecsConsecutifs, bloqueJusqua,
  creeLe, modifieLe, derniereConnexion }
```

Index unique sur `identifiant` (normalisé en minuscules), index sur
`professeurId`.

### `sessions`

```
{ _id,                 // identifiant de session, aléatoire
  compteId, role, professeurId,
  creeLe, expireLe }
```

Index TTL sur `expireLe`.

### `dotations`

```
{ _id, professeurId, anneeScolaire: "2026-2027",
  montantInitial,   // en centimes
  reportActif,      // le restant de l'année précédente est-il reporté ?
  modifications: [ { date, champ, ancienneValeur, nouvelleValeur, motif } ],
  creeLe, modifieLe }
```

Index unique sur `(professeurId, anneeScolaire)`. `reportActif` est faux pour la
première année saisie.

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

### Calcul du solde

Pour un professeur et une année, de façon récursive :

```
report(prof, annee)   = reportActif ? restant(prof, annéePrécédente) : 0
                        (0 si aucune dotation sur l'année précédente)
dotation(prof, annee) = montantInitial + report(prof, annee)
depense(prof, annee)  = somme des dépenses de ce professeur sur cette année
restant(prof, annee)  = dotation - depense
```

La récursion s'arrête à la première année sans `reportActif`. Aucune de ces valeurs
n'est stockée. La fonction est pure : elle prend les dotations et les dépenses d'un
professeur et rend ses soldes année par année, ce qui la rend testable sans base.

## Autorisation

Une seule règle, appliquée en un seul endroit, devant toutes les routes `/api` :

| Route | Administrateur | Professeur |
| --- | --- | --- |
| `POST /api/connexion`, `POST /api/deconnexion` | ✔ | ✔ |
| `GET /api/moi`, `POST /api/moi/mot-de-passe` | ✔ | ✔ |
| `GET /api/mon-espace` | — | ✔ (ses données seules) |
| `GET /api/mon-espace/depenses/:id/document` | — | ✔ (ses documents seuls) |
| Tout le reste de `/api` | ✔ | ✘ 403 |

Un professeur n'a aucune route qui prenne un identifiant de professeur en
paramètre : son espace est déduit de sa session, jamais de la requête. C'est la
protection structurelle du deuxième contre-objectif — il n'existe pas de paramètre
à falsifier.

## Stockage des documents

- Dossier `documents/<anneeScolaire>/` à la racine de l'application.
- Nom de fichier : `<idDepense>-<nom-origine-assaini>.<extension>`.
- Fichiers écartés : `documents/<anneeScolaire>/supprimes/<horodatage>-<nom>`.
- Le nom d'origine est conservé en base et proposé au téléchargement.
- Types acceptés : PDF, JPEG, PNG, `.docx`, `.xlsx`. Taille maximale : 10 Mo.
  *(proposé)*
- Le nom fourni par l'usager est assaini avant écriture (pas de séparateur de
  chemin, pas de `..`), et le fichier n'est jamais servi par un chemin construit
  depuis la requête : on passe par l'identifiant de la dépense, après contrôle des
  droits.
- Changer l'année d'imputation d'une dépense déplace son fichier.

## Amorçage

Au tout premier lancement, la base est vide. L'outil ouvre un écran d'amorçage qui
demande, en une fois : l'année scolaire de démarrage (pré-remplie d'après la date
du jour, bascule au 1er août) et le compte administrateur (identifiant et mot de
passe). Il bascule ensuite vers l'administration.

Tant qu'aucun compte administrateur n'existe, l'amorçage est la seule page
accessible ; dès qu'il existe, elle est fermée définitivement.

La mise en service se fait **en cours d'année 2026-2027**, avec des dépenses déjà
engagées depuis septembre et suivies jusqu'ici ailleurs. Elles seront ressaisies à
la main dans le formulaire de dépense ordinaire. Aucun écran d'import n'est
construit.

## Écrans

Navigation commune en haut de chaque page, rappelant l'année scolaire courante,
l'identité connectée et un bouton de déconnexion. Le menu diffère selon le rôle.

### 1. Connexion

Identifiant, mot de passe. En cas d'échec, un message unique et volontairement
vague (« identifiant ou mot de passe incorrect »), qui ne dit pas lequel des deux
est faux. Si le compte doit changer son mot de passe, la connexion mène directement
à l'écran de changement, et nulle part ailleurs.

### 2. Accueil

Pour le gestionnaire : trois accès (*Professeur - Saisir une dépense*, *Vue d'ensemble*,
*Administration*) et un bandeau avec l'année courante et le total restant.
Pour un professeur : redirection directe vers son espace.

### 3. Saisie d'une dépense — *gestionnaire*

```
 Professeur - Saisir une dépense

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

L'encart de solde apparaît dès qu'un professeur est choisi et se recharge à chaque
changement d'année ou de professeur. Montant supérieur au restant : avertissement,
sans blocage. Après succès : confirmation avec le nouveau solde, champs libellé /
montant / fichier vidés, année et professeur conservés pour enchaîner.

### 4. Vue d'ensemble — *gestionnaire*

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

Restant négatif en couleur d'alerte. Sélecteur d'année pour consulter et corriger
n'importe quelle année, avec un bandeau quand ce n'est pas l'année courante. Quand
une correction modifie le report d'une année suivante, l'outil le signale après
enregistrement.

### 5. Administration — *gestionnaire*

Trois blocs :

- **Professeurs et comptes** : tableau nom, prénom, état, état du compte. Pour
  chaque professeur : créer un compte (identifiant pré-rempli, mot de passe initial
  affiché une seule fois), réinitialiser le mot de passe, activer / désactiver.
- **Dotations** : pour l'année sélectionnée, chaque professeur actif avec son
  montant modifiable (motif exigé dès que le montant change) et l'état du report.
- **Nouvelle année scolaire** : accès à l'écran de clôture.

### 6. Clôture d'année scolaire — *gestionnaire*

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

Montant pré-rempli avec le `montantInitial` de l'année précédente. Case cochée :
`reportActif` vrai, la dotation suivra le restant réel même s'il évolue plus tard.
Restant négatif reportable, auquel cas la nouvelle dotation démarre amputée.
Validation confirmée, refusée si l'année cible a déjà des dotations.

### 7. Mon espace — *professeur*

```
 Bonjour Claire Martin                      Année [ 2026-2027 v ]

 +--------------------------------------------------------+
 |  Dotation        542,30   (500,00 + 42,30 reportés)     |
 |  Déjà dépensé    317,45                                 |
 |  Restant         224,85                                 |
 +--------------------------------------------------------+

 Mes dépenses
   12/09/2026  Manuels de géographie       48,90   [justificatif]
   03/10/2026  Fournitures atelier        122,00   [justificatif]
   15/11/2026  Sortie musée               146,55   —

 Une erreur ? Signalez-la au gestionnaire : lui seul peut corriger une dépense.
```

Lecture seule, strictement limitée au professeur connecté. Le sélecteur d'année
donne accès à ses années passées. Aucun total d'école, aucun autre professeur,
nulle part.

### 8. Changer mon mot de passe — *les deux rôles*

Mot de passe actuel, nouveau, confirmation. Imposé après une première connexion ou
une réinitialisation.

## Architecture technique

### Serveur

- **Fastify**, avec `@fastify/static` (pages), `@fastify/multipart`
  (téléversement) et `@fastify/cookie` (session).
- **Driver `mongodb` officiel**, sans Mongoose.
- Écoute sur `127.0.0.1:3000`.
- Couches : routes → domaine (soldes, reports, clôture, authentification) → dépôts.
  La logique de calcul et les règles de mot de passe restent pures et testables
  sans base.
- **Un seul point d'autorisation** : un hook `onRequest` sur `/api` résout la
  session, attache `{ compteId, role, professeurId }` à la requête, puis applique
  le tableau d'autorisation ci-dessus. Aucune route ne refait ce contrôle dans son
  coin — un contrôle dispersé est un contrôle qu'on oublie.
- Si MongoDB ne répond pas, le serveur démarre quand même et les pages affichent un
  message expliquant qu'il faut lancer Docker Desktop puis `docker compose up -d`.

### Sécurité

- Mots de passe hachés par `scrypt` (`node:crypto`), sel aléatoire de 16 octets par
  compte, comparaison en temps constant.
- Aucun mot de passe, hachage, sel, cookie ou en-tête d'autorisation dans les
  journaux.
- Cookie de session `HttpOnly`, `SameSite=Lax`, signé ; `Secure` activé par
  configuration, pour le jour de la mise en service réseau.
- Blocage temporaire après cinq échecs consécutifs sur un compte.
- Message d'échec de connexion identique que l'identifiant existe ou non.
- Les routes de l'espace professeur ne prennent jamais d'identifiant de professeur
  en paramètre.

### Base

- MongoDB 7 via `docker-compose.yml`, volume nommé, port `27017` publié sur la
  boucle locale uniquement.
- Index créés au démarrage, y compris l'index TTL des sessions.

### API JSON

Sous `/api`, en français :

- `POST /connexion`, `POST /deconnexion`, `GET /moi`, `POST /moi/mot-de-passe`
- `GET /amorcage` (état), `POST /amorcage` (année + compte administrateur)
- `GET|POST /professeurs`, `PUT /professeurs/:id`
- `POST /professeurs/:id/compte`, `POST /professeurs/:id/compte/mot-de-passe`
- `GET /dotations?annee=`, `PUT /dotations/:professeurId?annee=`
- `GET /depenses?annee=&professeurId=`, `POST /depenses` (multipart),
  `PUT /depenses/:id`, `DELETE /depenses/:id`, `GET /depenses/:id/document`
- `GET /synthese?annee=`
- `GET /mon-espace?annee=`, `GET /mon-espace/depenses/:id/document`
- `GET /annees`, `GET|PUT /parametres`
- `GET|POST /annees/cloture`

Les erreurs renvoient un code HTTP juste et un corps `{ message, details }`.

### Front

- Pages HTML statiques, JavaScript natif, aucun build.
- Composants `mg-*` pour tous les contrôles ; `mg-form` pour les formulaires,
  jamais un `<form>` natif ; tokens `--mg-b-*` uniquement.
- Thème clair. `lang="fr"`, titres hiérarchisés, un label sur chaque champ.
- Une réponse 401 renvoie à la page de connexion ; une 403 affiche un message, sans
  divulguer ce qui existe de l'autre côté.

### Tests

- **Unitaires** sur le domaine : soldes et reports (reports enchaînés, restant
  négatif, année sans dotation), arithmétique en centimes, clôture, assainissement
  des noms de fichiers, hachage et vérification des mots de passe, règles de
  blocage.
- **Intégration** sur l'API : cycle complet d'une dépense, clôture, répercussion
  d'une correction sur le report suivant.
- **Autorisation**, traitée comme un sujet de test à part entière : un professeur
  reçoit 403 sur chaque route d'administration ; son espace ne rend que ses
  données ; il ne peut pas télécharger le justificatif d'un autre ; une session
  expirée ou issue d'un compte désactivé est refusée.
- **Restitution** : un test vérifie qu'une sauvegarde se relit.

### Sauvegarde

- `npm run sauvegarde` : archive datée contenant un `mongodump` exécuté dans le
  conteneur et une copie de `documents/`, écrite dans `SAUVEGARDE_DIR`.
- `npm run restitution <archive>` : restauration base et documents.

### Démarrage

```
docker compose up -d      # la base
npm install
npm start                 # puis http://localhost:3000
```

Un `README.md` reprend ces étapes, explique où sont les documents, comment créer un
compte professeur, comment sauvegarder et restituer, et ce qu'il restera à faire
pour ouvrir l'outil aux professeurs sur le réseau de l'école.

## Laissé au constructeur

- Le découpage exact en fichiers et modules.
- Le nommage précis des champs internes non cités ici.
- La formulation des messages d'erreur et de confirmation.
- Les détails de mise en page à l'intérieur de chaque écran, tant que les
  composants du design system sont utilisés.
- La stratégie précise d'isolation de la base de test.
- Le format d'archive de sauvegarde.
- Les paramètres exacts de `scrypt`, tant qu'ils suivent les recommandations
  courantes.
