# Points connus et volontairement reportés

Relevés pendant la construction (28 novembre 2026) par les relectures tâche par tâche, puis triés
par la relecture générale de branche. Ceux qui devaient être corrigés avant livraison l'ont été ;
cette liste est ce qui reste, assumé, avec la raison du report.

L'outil fonctionne avec ces points. Ils sont écrits ici pour que personne n'ait à les redécouvrir,
et pour qu'on sache lesquels reprendre le jour où l'outil passera sur le réseau de l'école.

## Reportés

- **Tâche 2** — dotations en double sur la même année — la dernière écrase, en silence
- **Tâche 2** — `restantPour` recalcule tous les soldes à chaque appel — O(n²) si appelé
- **Tâche 2** — `dotationAnnee?.reportActif` testé en véracité et non en booléen strict.
- **Tâche 3** — pas de test sur un restant négatif ni sur un restant exactement nul
- **Tâche 3** — une entrée `choix` nulle lève un TypeError brut (hors brief) ; un
- **Tâche 4** — message d'erreur de taille mal arrondi ("10.00 Mo ... limite de 10 Mo").
- **Tâche 4** — longueur de nom de fichier non bornée (limites de chemin Windows).
- **Tâche 4** — pas de commentaire expliquant que `typeMime` est volontairement ignoré.
- **Tâche 4** — tests de message peu stricts (`/exe/`), pas de test octet nul / saut de ligne.
- **Tâche 5** — `identifiantPropose('Claire','Cœur')` donne `claire.c-ur` — `œ` et `æ` ne
- **Tâche 5** — le contrôle hexadécimal de `verifierMotDePasse` n'impose pas une longueur
- **Tâche 5** — le `try` de `verifierMotDePasse` englobe aussi les gardes — une faute de
- **Tâche 5** — `normaliserIdentifiant` lève un TypeError sur non-chaîne — la route de
- **Tâche 6** — `creerIndex` ne tolère pas un index préexistant aux options différentes.
- **Tâche 6** — `dotations.modifier` fait un read-then-update non atomique.
- **Tâche 6** — `MONGO_BASE_TEST` non documentée dans `.env.example` ; index
- **Tâche 6** — la garde ne couvre pas `MONGO_URI` pointant sur un autre serveur avec un
- **Tâche 6** — `commun.js lireParId` non vérifié côté validation d'entrée ; tests de
- **Tâche 7** — amorçage « vérifier puis créer » non atomique (fenêtre étroite, opération
- **Tâche 7** — `setNotFoundHandler` limité à la portée `/api` — un 404 hors `/api` rend
- **Tâche 7** — `7` magique et `connexion()` appelé dans la boucle du balayage de test.
- **Tâche 7** — `arreter` branché sur SIGINT/SIGTERM sans `.catch`.
- **Tâche 7** — `frameworkErrors` répond 400 inconditionnellement sans journaliser ; en
- **Tâche 8** — l'index `professeurId` de `comptes` n'est pas unique — « un compte par
- **Tâche 8** — N+1 sur `GET /api/professeurs` (une requête compte par professeur).
- **Tâche 8** — branches non testées — compte créé pour un professeur inactif, levée du
- **Tâche 8** — pas de `Cache-Control: no-store` sur les deux réponses qui portent le mot
- **Tâche 9** — `reportActif` absent à la création vaut `false` silencieusement, alors que
- **Tâche 9** — les chemins de validation stricte du cas *modification* ne sont pas testés
- **Tâche 9** — course négligeable si la dotation est supprimée entre la lecture et la
- **Tâche 10** — limites multipart autres que `fileSize` remontent en 413 sans
- **Tâche 10** — `PUT` résout la dépense avant de lire le corps — un 404 laisse le
- **Tâche 10** — retour arrière d'un changement d'année pouvant laisser une référence
- **Tâche 10** — `centimesRequis` dupliqué entre `depenses.js` et `dotations.js` -> à
- **Tâche 10** — double calcul de `cheminAbsolu` dans `servirDocument` ; découpage de
- **Tâche 11** — report testé sur deux années seulement dans la route (la chaîne à trois
- **Tâche 11** — pas de test sur deux dépenses à la même date (ordre stable par `_id`).
- **Tâche 11** — une requête `listerParAnnee` par année connue ; un `dotations.lister()`
- **Tâche 12** — le chemin d'échec de la bascule d'année n'est pas testé.
- **Tâche 12** — le test de `choix` malformé vérifie le jeu de clés du corps plutôt que
- **Tâche 13** — `vueDepense` est dupliquée à l'identique entre `mon-espace.js` et
- **Tâche 13** — pas de test sur un `professeurId` envoyé en **en-tête** ; le filtre
- **Tâche 14** — `setTimeout` non annulable sur la redirection de mauvais rôle ; liens de
- **Tâche 15** — vider le montant d'une dotation existante fait exiger un motif pour un
- **Tâche 15** — `mg-u-visually-hidden` vient du design system par CDN, non vérifiable
- **Tâche 16** — une requête périmée en échec affiche quand même son erreur (`recharger`
- **Tâche 17** — requête périmée affichant quand même son erreur ; pré-remplissage par
- **Tâche 18** — rien ne signale visuellement qu'une requête est en vol (le bouton de
- **Tâche 18** — les tests de double soumission et de noms accessibles sont des
- **Tâche 18** — après un 409 la modale reste ouverte sur des données périmées ; les
- **Tâche 19** — un changement d'année en échec laisse l'encart vide avec le sélecteur
- **Tâche 20** — si la copie des documents échoue après le renommage, le message ne dit
- **Tâche 20** — aucun test n'épingle « un `mongorestore` en échec ne touche pas aux
- **Tâche 20** — **une archive n'est restaurable que dans une base du même nom**
- **Tâche 20** — pas de garde de bon sens sur `DOCUMENTS_DIR` ; « Node 22 » n'est adossé à

## Risque résiduel le plus notable

- Les comportements **asynchrones** du front (vider avant l'attente, ignorer une réponse tardive,
  garde de double soumission, noms accessibles, absence d'écriture dans l'espace professeur) ne sont
  épinglés que par des assertions sur le texte source et par des passages manuels en navigateur :
  le projet n'a ni étape de construction ni harnais de test DOM. Voir la section correspondante du README.
- Le **verrouillage de connexion** autorise désormais 5 tentatives par quart d'heure au lieu d'une
  seule après le premier blocage. Arbitrage assumé (l'ancien comportement condamnait le compte
  d'administrateur, qu'aucun écran ne réinitialise). **À revoir avant toute ouverture réseau**, avec
  un délai croissant plutôt qu'un compteur à vie.
