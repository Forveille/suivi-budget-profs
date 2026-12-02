# Compte scolaire et extra-scolaire de l'école JMB

Cet outil sert à suivre, année civile par année civile (janvier à décembre), l'enveloppe de chaque professeur.
La dotation de chacun est calculée à partir des effectifs et versée en deux tranches (janvier et septembre).
Le gestionnaire enregistre les factures de chaque professeur, avec leur justificatif (fichier), contre cette enveloppe annuelle ;
en décembre, il crée l'année suivante. Chaque année est indépendante : ce qui n'est pas dépensé ne passe pas à l'année suivante.
Chaque professeur peut se connecter pour consulter son propre solde, en lecture seule.

> **Deux façons de faire tourner l'outil :**
> - **sur votre poste**, pour le modifier et le tester (Docker, `npm start`, `npm test`) : sections [Prérequis](#prérequis) à [Lancer les tests](#lancer-les-tests) ;
> - **sur l'ordinateur de l'école**, pour les professeurs : section [Installer sur l'ordinateur de l'école](#installer-sur-lordinateur-de-lécole),
>   avec une boîte à outils qui installe tout (aucun outil préalable, pas de Docker).

## Prérequis

- **Node 22 ou plus** (`node -v` doit afficher `v22.…` ou plus ; `package.json` l'exige).
- **Docker Desktop, lancé** : il héberge la base de données MongoDB.
- Une connexion Internet : les écrans chargent leurs styles depuis un CDN (jsdelivr).

## Démarrage

Dans le dossier de l'application, dans PowerShell (sous Git Bash, remplacez `Copy-Item` par `cp`) :

```powershell
Copy-Item .env.example .env   # une seule fois ; puis changez SECRET_COOKIE (voir ci-dessous)
docker compose up -d     # démarre la base de données
npm install              # une seule fois
npm start                # démarre l'application
```

Puis ouvrez <http://localhost:3000>.

Dans `.env`, remplacez la valeur de `SECRET_COOKIE` par une longue chaîne aléatoire, **et gardez-la** : définissez-la bien dans `.env`.
Sans elle, l'application tire un secret temporaire au sort à chaque démarrage (une ligne l'indique dans le journal) : **tout le monde est alors déconnecté à chaque redémarrage**, vous compris.
Si l'outil vous « oublie » sans arrêt, c'est presque toujours cela.

Pour arrêter : `Ctrl+C` dans le terminal de `npm start`. La base, elle, continue de tourner (`docker compose stop` pour l'arrêter).

### Le port 27018 (et pas 27017)

La base est publiée sur **`127.0.0.1:27018`**. Le port habituel de MongoDB, 27017, est déjà utilisé par un autre projet
sur cette machine : ne changez pas ce port, et ne pointez jamais cet outil dessus.
Le réglage est dans `docker-compose.yml` (côté machine) et dans `MONGO_URI` du fichier `.env`. Les deux doivent rester d'accord.

## Premier lancement

Sur une base vide, la page de connexion renvoie vers l'écran **Première configuration** (« amorçage »).
Il crée en une fois :

- l'**année** courante (forme `2026`) ;
- le **compte administrateur** (identifiant et mot de passe de votre choix, 12 caractères au moins).

Cet écran ne sert qu'une fois : dès qu'un administrateur existe, il redirige vers l'accueil.
Vous arrivez ensuite sur la page **Administration**.

## Créer un compte professeur et remettre son mot de passe

Dans **Administration** :

1. Ajoutez le professeur (**Ajouter le professeur**), puis saisissez ses élèves dans la section **Année et dotations** (voir ci-dessous).
2. Sur sa ligne, cliquez sur **Créer un compte** (l'identifiant proposé peut être modifié).
3. Une fenêtre affiche l'**identifiant** et le **mot de passe initial**. **Ce mot de passe n'est affiché qu'une seule fois** :
   il n'est stocké nulle part en clair. Notez-le et remettez-le au professeur avant de fermer la fenêtre.
4. À sa première connexion, le professeur est obligé de choisir son propre mot de passe.

Si le mot de passe est perdu : bouton **Réinitialiser le mot de passe** sur la ligne du professeur, qui en affiche un nouveau (une seule fois, lui aussi).

## Comment la dotation est calculée

Un exemple, pour une école de 140 élèves, avec les taux par défaut (52,50 €, 12,50 € et 42,50 € par élève) :

| Étape | Calcul | Montant |
|---|---|---|
| Montant alloué | 140 × 52,50 € | 7 350,00 € |
| École (papier, photocopieuse, bureautique, fichiers élèves) | 140 × 12,50 € | 1 750,00 € |
| À partager | 7 350 − 1 750 | 5 600,00 € |
| Tranche 1 (janvier à juillet) | 75 % | 4 200,00 € |
| Tranche 2 (septembre à décembre) | 25 % | 1 400,00 € |

- Chaque tranche est partagée entre les professeurs **au prorata de leurs élèves** : effectifs de janvier pour la tranche 1, effectifs de septembre pour la tranche 2.
  Le partage est exact au centime : la somme des parts est toujours égale à l'enveloppe (les centimes restants vont aux plus forts restes).
- Les **taux par élève** (montant alloué, part de l'école, extra-scolaire) appartiennent à chaque année. Ils se saisissent en créant l'année suivante
  (pré-remplis avec ceux de l'année en cours) et se corrigent dans l'administration ; l'écran affiche toujours les taux de l'année consultée.
  La somme à partager est toujours montant alloué − budget de l'école ; l'extra-scolaire reste à part.
- Le **montant alloué** est calculé, mais modifiable : la part de l'école reste élèves × part de l'école par élève, c'est la somme à partager qui change. Videz le champ pour revenir au calcul.
- **Aucun montant de professeur ne se saisit** : tout découle des effectifs. Les deux tranches forment une seule enveloppe annuelle, dont on retire les factures de l'année.
- Toute modification d'une valeur déjà saisie (élèves, montant alloué, taux par élève, effectifs) demande un motif, conservé dans l'historique.

## Le déroulé d'une année

1. **Décembre — créer l'année suivante** : menu **Nouvelle année**. Saisissez le nombre d'élèves de l'école, éventuellement le montant alloué et les taux par élève,
   puis, pour chaque professeur actif, ses élèves de janvier. L'aperçu du partage s'affiche en direct.
   La validation crée l'année et en fait l'année courante.
2. **Toute l'année** : saisissez les factures (**Professeurs › Saisir une dépense**).
   Les fournitures de l'école (papier de photocopieuse, crayons, livrets…) se saisissent à part, dans le menu **École** :
   elles s'imputent sur le budget de l'école de l'année (élèves de l'école en janvier × part de l'école par élève, soit 1 750,00 € pour 140 élèves au taux par défaut).
   La page montre le budget, le dépensé et le reste, et la liste des dépenses à corriger ou supprimer. Ce budget ne touche jamais
   à l'argent des professeurs : leurs soldes, la vue d'ensemble et la tranche 2 l'ignorent.
   Les dépenses extra-scolaires se saisissent de la même façon dans le menu **Extra-scolaire**, sur un budget à part,
   hors du montant alloué : élèves de l'école en janvier × extra-scolaire par élève, soit 5 950,00 € pour 140 élèves au taux par défaut.
   Ni les professeurs ni l'école n'y touchent.
3. **Septembre — la tranche 2** : ajoutez ou désactivez d'abord les professeurs qui arrivent ou partent, puis ouvrez le menu **Tranche 2**.
   Les effectifs y sont préremplis avec ceux de janvier ; corrigez-les si besoin, vérifiez l'aperçu, puis **Valider la tranche 2**.
   Tant que cette validation n'est pas faite, les professeurs voient « Tranche 2 : en septembre ».
4. **Arrivées et départs** : un professeur arrivé en septembre n'a que la tranche 2. **Désactiver** un professeur lui retire sa tranche 2
   de l'année courante (ses années passées ne bougent pas) : elle est repartagée entre les autres. Ce qui lui reste de l'année
   (tranche 1 − dépenses) est **reversé** : il s'ajoute aux 25 % de la tranche 2 et se partage aussi entre les autres
   (« 1 400,00 € + 150,00 € reversés par … »). La fenêtre de confirmation annonce les deux montants. Le montant reversé est recalculé
   à chaque affichage : il suit les effectifs de tranche 1 corrigés après le départ.
   Le réactiver lui rend son reste, mais pas sa tranche 2 : ressaisissez son effectif dans **Administration**.
5. **Corrections** : dans **Administration**, section **Année et dotations**, tout se corrige à tout moment (élèves de l'école, montant alloué, effectifs),
   sur l'année courante comme sur une année passée. Tous les montants se recalculent.

## Passer à l'année civile (une seule fois)

La première version comptait en années scolaires (`2026-2027`). La base ne contenait que des essais : ils ne sont pas convertis.
Après une sauvegarde, une commande efface les dotations et les dépenses d'essai, garde les professeurs et leurs comptes,
met les justificatifs de côté (dans un dossier voisin `documents-remplaces-…`, jamais détruits) et fait de 2026 l'année courante :

```bash
npm run sauvegarde
npm run passage-annee-civile -- 2026
```

Arrêtez d’abord l’application (`Ctrl+C`) : tant que la base contient des données de l’ancienne année scolaire, elle refuse de s’y connecter et le dit dans son journal.
La commande demande confirmation (tapez `oui`). Ensuite, dans **Administration**, saisissez le nombre d'élèves de l'école 2026 et les effectifs de chaque professeur ;
en décembre, créez 2027 avec **Nouvelle année**.

## Si le gestionnaire a perdu son mot de passe

Un professeur qui a perdu son mot de passe se règle dans **Administration** ; pour le compte du gestionnaire lui-même, il n'y a pas d'écran (personne d'autre ne peut le réinitialiser).
Après cinq erreurs de mot de passe, un compte est bloqué quinze minutes ; le compteur repart de zéro à ce moment-là, donc une faute de frappe ultérieure ne bloque pas à nouveau.

Pour reprendre la main : arrêtez l'application (`Ctrl+C`), puis, dans le dossier de l'application :

```bash
docker compose exec mongo mongosh suivi-budget-profs --eval 'db.comptes.deleteOne({role:"administrateur"})'
```

(remplacez `suivi-budget-profs` par la valeur de `MONGO_BASE` si vous l'avez changée). Relancez `npm start` : l'écran **Première configuration** se rouvre.
Recréez le compte gestionnaire et **saisissez de nouveau l'année courante** (elle remplace l'ancienne valeur) ; professeurs, comptes des professeurs, dotations, dépenses et documents ne sont pas touchés.
Les anciennes sessions du gestionnaire cessent de fonctionner. Ce qui précède a été vérifié en lisant le code (`POST /api/amorcage` n'est refusé que tant qu'un administrateur existe ; l'année est écrite par un `upsert`) ; la commande `mongosh` elle-même n'a pas été lancée sur une base réelle.

## Où sont les documents

Les justificatifs sont des fichiers dans le dossier `documents/` (réglable avec `DOCUMENTS_DIR`), rangés par année :
`documents/2026/…`. Ce dossier n'est pas dans git.

Un justificatif n'est **jamais détruit**. Quand on supprime une dépense, ou qu'on remplace son justificatif par un autre,
l'ancien fichier est déplacé dans `documents/<annee>/supprimes/` (précédé de la date et de l'heure). Il suffit de l'y retrouver pour le récupérer.
La ligne de dépense, elle, disparaît bien de la base.

## Sauvegarder

Deux choses doivent voyager ensemble : la **base** et le dossier **`documents/`**. Une base sans ses justificatifs, ou l'inverse, ne restaure rien d'utile.

```bash
npm run sauvegarde
```

Docker Desktop doit être lancé et la base démarrée (`docker compose up -d`).
La commande écrit un dossier daté, par exemple `2026-11-28_14-05-09`, dans `SAUVEGARDE_DIR`
(par défaut `../sauvegardes-suivi-budget`, c'est-à-dire **à côté** du dossier de l'application, pas dedans).
Il contient `base.archive` (la base) et `documents/` (copie des justificatifs).
Sauvegardez de préférence quand personne n'est en train de saisir une dépense : le comportement d'une sauvegarde prise en pleine écriture n'a pas été vérifié.

**Une sauvegarde rangée sur la même machine disparaît avec elle** (disque mort, vol, effacement).
Copiez régulièrement le dossier daté ailleurs : clé USB, OneDrive.
Pensez à sauvegarder avant de créer une nouvelle année.

## Restituer une sauvegarde

```bash
npm run restitution ../sauvegardes-suivi-budget/2026-11-28_14-05-09
```

(en remplaçant par le dossier daté voulu). La commande :

1. vérifie que Docker répond et que le dossier donné est bien une sauvegarde complète ;
2. **vous demande confirmation** en nommant la base et le dossier de documents qui vont être **remplacés**, et le dossier où l'ancien sera déplacé : tapez `oui` pour continuer, tout le reste annule sans rien toucher ;
3. restaure la base (`mongorestore --drop`), puis **déplace** le dossier `documents/` actuel dans un dossier voisin horodaté (par exemple `documents-remplaces-20261128-143000/`) et le remplace par celui de la sauvegarde. La commande indique à la fin où est parti l'ancien dossier.

La base actuelle, elle, est bien remplacée : tout ce qui y a été saisi depuis la sauvegarde est perdu. Les justificatifs, eux, ne sont pas détruits : retrouvez-les dans le dossier `documents-remplaces-…`. Arrêtez l'application (`Ctrl+C`) avant de restituer.

**Une archive ne se restitue que dans une base du même nom** que celle qui l'a produite : la commande ne restaure que les données de la base nommée par `MONGO_BASE` (`--nsInclude`).
Si le nom a changé entre la sauvegarde et la restitution, `mongorestore` ne restaurerait vraisemblablement rien tout en se terminant sans erreur (comportement attendu d'après la documentation de `--nsInclude`, **non rejoué ici**), et le script afficherait malgré tout « Restitution terminée ».
Dans ce cas la base resterait inchangée, **mais le dossier `documents/` serait remplacé quand même** par celui de la sauvegarde : rien n'est détruit (l'ancien dossier est déplacé dans `documents-remplaces-…`), mais base et justificatifs ne correspondraient plus.
Avant de restituer, vérifiez donc que `MONGO_BASE` est la base d'où vient la sauvegarde ; après, ouvrez l'application et vérifiez que les données attendues sont là.

Une restitution complète est vérifiée par un test (`test/sauvegarde.test.js`) sur une base de test (`suivi-budget-profs-test`)
et un dossier temporaire : professeurs, comptes, dotations, dépenses et fichiers sont retrouvés à l'identique.
Ce test ne touche ni la vraie base ni le vrai dossier `documents/`.

## Si une page dit que la base est injoignable

Le message est : « La base de données est injoignable. Démarrez-la avec « docker compose up -d », puis réessayez. »

1. Lancez **Docker Desktop** et attendez qu'il soit prêt.
2. Dans le dossier de l'application : `docker compose up -d`.
3. Réessayez. Pas besoin de redémarrer l'application : elle retente la connexion toute seule toutes les 10 secondes.

Si cela persiste, vérifiez avec `docker compose ps` que le service `mongo` est bien démarré et publié sur `127.0.0.1:27018`.

## Lancer les tests

```bash
npm test
```

La base doit être démarrée. Les tests n'utilisent que la base `suivi-budget-profs-test` (le nom d'une base de test doit se terminer par `-test`, sinon ils refusent de tourner).
Pour utiliser une autre base de test, définissez `MONGO_BASE_TEST` (voir `.env.example`) : son nom doit lui aussi se terminer par `-test`.

### Ce que les tests ne couvrent pas

Les comportements asynchrones du front (champ vidé avant l'attente de la réponse, réponse tardive ignorée, protection contre le double envoi,
noms accessibles des contrôles, absence totale d'écriture dans l'espace professeur) sont vérifiés **par relecture et par un passage manuel dans Chrome sans interface**,
et **non par un test qui s'exécute** : le projet n'a pas d'étape de build ni de lanceur de tests de DOM. Seule la logique pure (`public/js/calculs.js`) et le serveur sont testés automatiquement.
Une régression sur ces points ne serait donc pas signalée par `npm test`.

## Installer sur l'ordinateur de l'école

Cette section est pour vous, sans connaissance technique. À la fin, les professeurs consultent leur solde depuis les postes de l'école,
et vous gérez tout depuis n'importe quel poste de l'école. Rien n'est ouvert sur Internet.

### Ce qu'il faut

- Un ordinateur sous **Windows 11**, sur le réseau de l'école, **allumé** quand les professeurs consultent (le site démarre tout seul à l'allumage).
- Un compte **administrateur** sur cet ordinateur, **avec un mot de passe** (indispensable pour le Bureau à distance).
- Un accès à **Internet** pendant l'installation (les outils se téléchargent).
- Pour ouvrir cet ordinateur à distance (Bureau à distance) : Windows 11 **Professionnel** ou **Éducation**. Sur l'édition Famille, tout le reste fonctionne.

**Conseil, avant d'installer** : donnez à l'ordinateur un nom simple, car c'est l'adresse que taperont les professeurs.
*Paramètres › Système › Informations système › Renommer ce PC*, par exemple `SUIVI-BUDGET`, puis redémarrez. Ici, on l'appelle `NOM-DU-PC`.

### 1. Fabriquer la boîte à outils (sur votre poste)

Dans le dossier de l'application, sur **votre** poste :

```bash
npm run boite-a-outils
```

Vous obtenez `dist\suivi-budget-installation.zip`. Copiez-le sur l'ordinateur de l'école (clé USB, partage réseau…).

### 2. Installer (sur l'ordinateur de l'école)

1. **Dézippez** le fichier : clic droit sur le zip › *Extraire tout…* › *Extraire*. (Ne lancez rien depuis l'intérieur du zip.)
2. Dans le dossier extrait, **double-cliquez sur `Installer.cmd`**.
   - Si Windows affiche « *Windows a protégé votre ordinateur* » : cliquez sur *Informations complémentaires*, puis *Exécuter quand même*.
   - Windows demande « *Voulez-vous autoriser cette application à apporter des modifications…* » : cliquez sur **Oui**.
3. Une fenêtre noire déroule l'installation, étape par étape. **Comptez 5 à 15 minutes** (téléchargements). Ne la fermez pas.
4. À la fin, elle affiche un **résumé** (aussi enregistré dans `C:\SuiviBudget\LISEZ-MOI-installation.txt`) et ouvre le site.
   La première fois, le site propose la **Première configuration** : l'année courante et votre compte administrateur (voir [Premier lancement](#premier-lancement)).

Si la fenêtre affiche « *L'installation s'est arrêtée* », lisez la raison donnée, corrigez (souvent : pas d'Internet), puis relancez `Installer.cmd` : rien n'est perdu.
Si l'école passe par un **proxy** pour aller sur Internet, le téléchargement des dépendances du site (étape « Site ») peut échouer : demandez alors à la personne qui gère le réseau.

Ce que l'installation met en place :

- tout dans **`C:\SuiviBudget`** : le site, ses outils (Node.js, MongoDB, téléchargés depuis leurs sites officiels et vérifiés par leur empreinte),
  la base, les justificatifs (`donnees\`), les sauvegardes, le certificat, la configuration (`config\site.env`) et les journaux.
  Ce dossier est **réservé au système et aux administrateurs** : un autre compte Windows du PC ne peut ni le lire ni le modifier.
  Pour l'ouvrir dans l'Explorateur, Windows vous demandera une autorisation (*Continuer*) ;
- le **démarrage automatique** de la base et du site à l'allumage du PC, même sans session ouverte (tâches planifiées « Suivi budget - … ») ;
- une **sauvegarde automatique chaque jour** à 12 h 30 (ou dès que le PC est allumé, s'il était éteint), dans `C:\SuiviBudget\sauvegardes` ;
- le **pare-feu** : le site (ports 443 et 80) est ouvert aux postes **du réseau de l'école seulement** ; la base, elle, n'est jamais visible du réseau ;
- le **Bureau à distance**, depuis le réseau de l'école seulement ;
- **MongoDB Compass**, pour consulter et modifier la base ;
- sur le bureau : *Suivi budget (site)*, *Suivi budget - Sauvegarder maintenant*, *Suivi budget - Restituer une sauvegarde*, *Suivi budget - Consulter la base*.
  *Sauvegarder* et *Restituer* demandent l'autorisation d'administrateur (cliquez sur **Oui**).

### 3. Ce que voient les professeurs

Ils ouvrent leur navigateur sur un poste de l'école et tapent **`https://NOM-DU-PC`** (ou simplement `NOM-DU-PC` : `http://` renvoie vers `https://`).

**La première fois, le navigateur avertit** : « *Votre connexion n'est pas privée* » (Edge, Chrome) ou « *Attention : risque probable de sécurité* » (Firefox).
C'est normal : le certificat a été créé par l'installation, pas par une autorité connue des navigateurs. La connexion est bien chiffrée.

- Edge ou Chrome : *Paramètres avancés* › *Continuer vers NOM-DU-PC (non sécurisé)*.
- Firefox : *Avancé…* › *Accepter le risque et poursuivre*.

**Pour supprimer cet avertissement sur un poste** (facultatif, à faire une fois par poste, avec un compte administrateur du poste) :
copiez `C:\SuiviBudget\certificat\suivi-budget.cer` sur le poste, double-cliquez dessus › *Installer le certificat…* › *Ordinateur local* ›
*Placer tous les certificats dans le magasin suivant* › *Parcourir* › **Autorités de certification racines de confiance** › *Suivant* › *Terminer*.
Redémarrez le navigateur. (Firefox garde ses propres réglages : il faut y accepter l'avertissement une fois.)

Les professeurs ne peuvent pas atteindre le site depuis chez eux : c'est voulu.

### 4. Vous, depuis l'ordinateur de l'école ou un autre poste

- **Le site** : `https://NOM-DU-PC`, depuis n'importe quel poste de l'école, avec votre compte administrateur du site.
- **Ouvrir l'ordinateur de l'école à distance** : sur un autre poste de l'école, touche Windows, tapez **Connexion Bureau à distance**,
  ordinateur `NOM-DU-PC`, puis le compte Windows et le mot de passe **de l'ordinateur de l'école**. Vous retrouvez son bureau et ses raccourcis.
- **Consulter ou modifier la base** : sur l'ordinateur de l'école (ou par le Bureau à distance), double-cliquez sur *Suivi budget - Consulter la base*,
  puis *Connect* ; la base s'appelle `suivi-budget-profs`. (Si le raccourci n'ouvre pas la connexion : collez l'adresse
  `mongodb://127.0.0.1:27018/?directConnection=true` dans Compass.)

  **Prudence avec les modifications dans Compass** : le site recalcule dotations et soldes à partir de ce qui est enregistré, donc une correction
  (un effectif, un montant de dépense) se répercute bien. Mais Compass ne demande **aucun motif** et la modification **n'entre pas dans l'historique** ;
  une valeur mal tapée (du texte à la place d'un nombre, un montant en euros au lieu de centimes : `12,50 €` s'écrit `1250`) peut casser l'affichage.
  **Faites une sauvegarde avant** (*Suivi budget - Sauvegarder maintenant*), et préférez le site quand il sait faire la modification.

### 5. Sauvegarder et restituer

- **Automatique** : une sauvegarde par jour dans `C:\SuiviBudget\sauvegardes` (un dossier daté, avec la base et les justificatifs).
  Pour que le disque ne se remplisse pas, seules les **14 plus récentes** et **la dernière de chaque mois sur un an** sont gardées ; les autres sont supprimées après chaque nouvelle sauvegarde réussie.
- **À la main** : *Suivi budget - Sauvegarder maintenant* sur le bureau ; la fenêtre indique le dossier créé.
- **Copiez régulièrement** le dernier dossier de `C:\SuiviBudget\sauvegardes` sur une clé USB : une sauvegarde restée sur le PC disparaît avec lui.
- **Restituer** : glissez le dossier daté voulu sur le raccourci *Suivi budget - Restituer une sauvegarde*, lisez l'avertissement, tapez `oui`.
  La base est remplacée par celle de la sauvegarde ; les justificatifs actuels ne sont pas détruits mais déplacés à côté (voir [Restituer une sauvegarde](#restituer-une-sauvegarde)).
  Juste avant, une **sauvegarde de sécurité** de l'état actuel est faite automatiquement : en cas de problème, la fenêtre indique son dossier, à restituer pour revenir en arrière.
  Faites-le quand personne n'utilise le site.

### 6. Mettre à jour le site (après une modification sur votre poste)

1. Sur **votre poste** : modifiez, puis vérifiez (`npm test`, `npm start` et <http://localhost:3000>). Votre poste garde Docker et ses habitudes : rien ne change pour vous.
2. Toujours sur votre poste : `npm run boite-a-outils`.
3. Copiez le nouveau zip sur l'ordinateur de l'école, dézippez-le, double-cliquez sur `Installer.cmd`.

L'installation reconnaît une installation existante : elle **remplace seulement le site** et garde la base, les justificatifs, le secret des sessions
(personne n'est déconnecté), le certificat et les sauvegardes. Les professeurs sont simplement coupés une minute.
Les réglages de `config\site.env` sont réécrits par l'installation : n'y faites pas de modification à la main, elle serait perdue.
Si une sauvegarde ou une restitution est en cours, l'installation refuse de continuer : attendez la fin, puis relancez.

### Si quelque chose ne va pas

| Ce qui se passe | Que faire |
|---|---|
| Le site ne répond pas | Redémarrez l'ordinateur de l'école (attendez 1 à 2 minutes). Sinon, regardez `C:\SuiviBudget\journaux\site.log` et `base.log`. |
| « La base de données est injoignable » | La base démarre plus lentement que le site : attendez une minute, le site se reconnecte tout seul. Sinon, redémarrez le PC. |
| Un professeur ne joint pas le site | Vérifiez qu'il est sur le réseau de l'école et qu'il tape bien `https://NOM-DU-PC`. Essayez avec l'adresse IP indiquée dans le résumé de l'installation. Si les postes des professeurs sont sur **un autre réseau** que l'ordinateur de l'école (réseau pédagogique et réseau administratif séparés, par exemple), le pare-feu les bloque : il n'ouvre le site qu'au réseau de l'ordinateur. Demandez à la personne qui gère le réseau. |
| Vous avez renommé l'ordinateur après l'installation | Supprimez le dossier `C:\SuiviBudget\certificat`, puis relancez `Installer.cmd` : un nouveau certificat est créé au nouveau nom. |
| Rien ne va plus | Relancez `Installer.cmd` : il remet tout en place sans toucher aux données. |

### Ce qui protège les données

- Les mots de passe et les pages circulent **chiffrés** (HTTPS), avec un cookie de session réservé au HTTPS.
- Le site n'est joignable **que depuis le réseau de l'école** ; la base, elle, **seulement depuis l'ordinateur de l'école lui-même** (elle n'a pas de mot de passe).
- Le secret des sessions et le mot de passe du certificat sont tirés au hasard à l'installation (`C:\SuiviBudget\config\site.env`) : ne diffusez pas ce fichier.
- L'ordinateur de l'école doit rester à jour (Windows Update) et son compte administrateur avoir un mot de passe solide.

## Aide-mémoire des commandes

| Commande | Effet |
|---|---|
| `docker compose up -d` | démarre la base |
| `npm start` | démarre l'application sur <http://localhost:3000> |
| `npm run sauvegarde` | écrit une sauvegarde datée (base + documents) |
| `npm run restitution <dossier>` | restaure une sauvegarde, après confirmation |
| `npm run passage-annee-civile -- 2026` | une seule fois : efface les essais et passe à l'année civile, après confirmation |
| `npm test` | lance les tests |
| `npm run boite-a-outils` | fabrique `dist/suivi-budget-installation.zip`, à installer sur l'ordinateur de l'école |
