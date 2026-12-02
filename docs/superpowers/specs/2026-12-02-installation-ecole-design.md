# Installation sur l'ordinateur de l'école — conception courte

## Intention

Installer le site sur un ordinateur du réseau de l'école (Windows 11, la gestionnaire est administratrice,
accès Internet), sans aucun outil d'hébergement préalable, pour que les professeurs consultent leur solde
depuis les postes de l'école et que la gestionnaire saisisse dépenses et années. Une néophyte doit pouvoir le faire.

## Décidé avec la gestionnaire

- **Approche A** : une boîte à outils (un zip) contenant le site et un `Installer.cmd` ; tout repose sur
  Windows (PowerShell, tâches planifiées, pare-feu, certificat auto-signé), sans Docker.
- **HTTPS** avec un certificat créé par la boîte à outils (avertissement du navigateur une fois par poste).
- **Accès depuis l'école seulement** : rien n'est ouvert sur Internet (pare-feu limité au sous-réseau local).
- **Compass** (édition complète : la gestionnaire veut pouvoir **modifier** des valeurs) pour consulter et
  corriger la base sur l'ordinateur de l'école, avec un raccourci. Le README prévient : une modification faite
  dans Compass ne demande pas de motif et n'entre pas dans l'historique.
- **Bureau à distance Windows** activé, pour ouvrir l'ordinateur de l'école depuis un autre poste du réseau.

## Mes choix (à corriger si besoin)

- Versions figées, publiées depuis au moins deux semaines, vérifiées par empreinte SHA-256 au téléchargement :
  Node.js 22.23.5, MongoDB 7.0.48 (comme l'image Docker `mongo:7`), outils MongoDB 100.20.1, Compass 1.53.2.
- Tout dans `C:\SuiviBudget` : `application`, `outils`, `donnees\base`, `donnees\documents`, `sauvegardes`,
  `certificat`, `journaux`, `config`.
- Le site sert lui-même le HTTPS sur le port 443 (`https://NOM-DU-PC`) ; un petit serveur sur le port 80 redirige
  `http://` vers `https://`. La base écoute sur `127.0.0.1:27018`, jamais sur le réseau (elle n'a pas de mot de passe).
- Démarrage de la base et du site à l'allumage, sans session ouverte : tâches planifiées « au démarrage » (compte SYSTEM).
- Sauvegarde automatique chaque jour à 12 h 30 (rattrapée si le PC était éteint), avec les outils MongoDB locaux.
- Pare-feu : 80 et 443 en entrée, depuis le sous-réseau local seulement. Bureau à distance : idem, avec
  authentification au niveau du réseau ; refusé proprement sur Windows Famille (non pris en charge).
- Relancer `Installer.cmd` sur une machine déjà installée = **mise à jour** : le site est remplacé, la
  configuration, la base, les documents, le certificat et les sauvegardes sont gardés.
- La boîte à outils se fabrique par `npm run boite-a-outils` (zip dans `dist/`), sans tests, ni `.env`, ni documents.

## Approches considérées

- **A** (retenue) : script PowerShell, Node sert le HTTPS, uniquement des outils Windows.
- **B** : A + Caddy en proxy HTTPS — un logiciel de plus, sans gain ici.
- **C** : Docker Desktop — lourd et fragile pour une néophyte.

## Changements du code

- `src/configuration.js` : lit hôte, port, HTTPS (fichier PFX + mot de passe), port de redirection, depuis l'environnement.
- `src/serveur.js` / `src/application.js` : écoute configurable, HTTPS, redirection http → https.
- `scripts/outils-mongo.js` : `mongodump` / `mongorestore` par Docker (développement) **ou** par les outils locaux
  (`MONGO_OUTILS_DIR`, installation de l'école) ; sauvegarde et restitution l'utilisent.
- `installation/` : `Installer.cmd`, `installer.ps1`, `Sauvegarder.cmd`.
- `scripts/boite-a-outils.js` : fabrique le zip.
- README : « Installer sur l'ordinateur de l'école », pour une néophyte.

## Limites connues

- Le script d'installation complet (droits d'administrateur, tâches SYSTEM, pare-feu, Bureau à distance) ne peut pas
  être exécuté sur le poste de développement (pas de droits d'administrateur) : il est vérifié par analyse syntaxique,
  par tests de contenu et par un mode d'essai sans administrateur (téléchargements, empreintes, installation des
  dépendances, base et site en HTTPS) ; le reste sera validé lors de la première installation réelle.
