# Compte scolaire et extra-scolaire de l'école JMB

Cet outil sert à suivre, année civile par année civile (janvier à décembre), l'enveloppe de chaque professeur.
La dotation de chacun est calculée à partir des effectifs et versée en deux tranches (janvier et septembre).
Le gestionnaire enregistre les factures de chaque professeur, avec leur justificatif (fichier), contre cette enveloppe annuelle ;
en décembre, il crée l'année suivante. Chaque année est indépendante : ce qui n'est pas dépensé ne passe pas à l'année suivante.
Chaque professeur peut se connecter pour consulter son propre solde, en lecture seule.

> **Cette version n'est pas prête pour le réseau.** Elle ne fonctionne que sur la machine où elle tourne.
> Ne l'ouvrez pas aux professeurs avant d'avoir fait tout ce qui est listé dans
> [Pour ouvrir l'outil aux professeurs](#pour-ouvrir-loutil-aux-professeurs).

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
2. **Toute l'année** : saisissez les factures (**Professeur - Saisir une dépense**).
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
Sauvegardez de préférence quand personne n'est en train de Professeur - Saisir une dépense : le comportement d'une sauvegarde prise en pleine écriture n'a pas été vérifié.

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

## Pour ouvrir l'outil aux professeurs

**Aujourd'hui, ce n'est pas prêt.** L'application n'écoute que sur la machine elle-même (`127.0.0.1`), sans HTTPS, et rien ne sauvegarde automatiquement.
Avant de la proposer aux professeurs, il reste à faire :

- [ ] **Une machine allumée** en permanence (ou aux heures où les professeurs consultent) pour héberger l'application et la base.
- [ ] **Une adresse stable** que les professeurs peuvent taper (nom de machine ou nom de domaine, pas `localhost`).
- [ ] **HTTPS** : les mots de passe ne doivent jamais circuler en clair sur le réseau. Il faut un certificat et, en pratique, un serveur frontal (proxy inverse) devant l'application.
- [ ] **`COOKIE_SECURE=true`** dans `.env`, une fois l'HTTPS en place (sinon le cookie de session circule sans protection ; mais à `true` il ne fonctionne plus en `http://`).
- [ ] **Écoute hors boucle locale** : l'hôte `127.0.0.1` est écrit en dur dans `src/serveur.js` ; il faut le rendre configurable (ou placer le proxy inverse sur la même machine, ce qui évite de l'ouvrir).
  Laissez la base MongoDB sur `127.0.0.1` : elle n'a pas de mot de passe et ne doit jamais être exposée.
- [ ] **Sauvegarde automatisée** : aujourd'hui `npm run sauvegarde` est lancé à la main. Programmez-la (tâche planifiée Windows) et copiez le résultat hors de la machine.
- [ ] Un `SECRET_COOKIE` long et aléatoire, propre à cette installation.

## Aide-mémoire des commandes

| Commande | Effet |
|---|---|
| `docker compose up -d` | démarre la base |
| `npm start` | démarre l'application sur <http://localhost:3000> |
| `npm run sauvegarde` | écrit une sauvegarde datée (base + documents) |
| `npm run restitution <dossier>` | restaure une sauvegarde, après confirmation |
| `npm run passage-annee-civile -- 2026` | une seule fois : efface les essais et passe à l'année civile, après confirmation |
| `npm test` | lance les tests |
