import { createReadStream } from 'node:fs';
import { constants, copyFile, mkdir, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { erreurIntrouvable, erreurValidation } from './erreurs.js';
import { cheminDocument, cheminRebut, typeApercu, verifierFichier } from './domaine/fichiers.js';

const TYPE_PAR_DEFAUT = 'application/octet-stream';
const TYPE_MIME_SUR = /^[A-Za-z0-9][A-Za-z0-9.+-]*\/[A-Za-z0-9][A-Za-z0-9.+-]*$/;
const SEGMENT_SUR = /^[A-Za-z0-9_-]+$/;
const MAX_TENTATIVES = 1000;

/** Le type vient du navigateur : on ne le recopie dans un en-tête que s'il est bien formé. */
const typeMimeSur = (typeMime) => (typeof typeMime === 'string' && TYPE_MIME_SUR.test(typeMime) ? typeMime : TYPE_PAR_DEFAUT);

/** Encodage RFC 5987 : `encodeURIComponent` laisse passer `'()*`, qu'il faut échapper. */
const encoderNom = (nom) => encodeURIComponent(nom).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

const conflitExistant = (erreur) => erreur?.code === 'EEXIST';

/** Insère `-2`, `-3`… avant l'extension : `x.pdf` devient `x-2.pdf`. */
function avecSuffixe(cheminRelatif, rang) {
  if (rang === 1) return cheminRelatif;
  const { dir, name, ext } = path.posix.parse(cheminRelatif);
  return path.posix.join(dir, `${name}-${rang}${ext}`);
}

/**
 * Seule couche qui touche le disque. `racine` est le dossier des documents ;
 * sans lui, toute opération échoue plutôt que d'écrire à un endroit par défaut.
 * Jamais d'écrasement, jamais de suppression : un justificatif qu'on retire
 * est déplacé sous `<annee>/supprimes/`.
 * @param {{ racine?: string }} [options]
 */
export function creerStockage({ racine } = {}) {
  const racineAbsolue = () => {
    if (!racine) throw new Error('Dossier des documents non configuré.');
    return path.resolve(racine);
  };

  /** Chemin absolu d'un chemin relatif enregistré ; refuse tout ce qui sortirait du dossier. */
  function cheminAbsolu(cheminRelatif) {
    const base = racineAbsolue();
    const cible = typeof cheminRelatif === 'string' ? path.resolve(base, cheminRelatif) : '';
    if (!cible.startsWith(base + path.sep)) {
      throw new Error('Chemin de document hors du dossier des documents.');
    }
    return cible;
  }

  /** Écrit sous le premier nom libre ; `ecrire(cheminAbsolu)` doit échouer en EEXIST si la cible existe. */
  async function versNomLibre(cheminRelatif, ecrire) {
    for (let rang = 1; rang <= MAX_TENTATIVES; rang += 1) {
      const candidat = avecSuffixe(cheminRelatif, rang);
      const absolu = cheminAbsolu(candidat);
      await mkdir(path.dirname(absolu), { recursive: true });
      try {
        await ecrire(absolu);
        return candidat;
      } catch (erreur) {
        if (!conflitExistant(erreur)) throw erreur;
      }
    }
    throw new Error(`Aucun nom libre pour « ${cheminRelatif} ».`);
  }

  /** Déplacement sans écrasement : copie exclusive, puis retrait de la source. */
  async function deplacer(source, cibleRelative) {
    const depart = cheminAbsolu(source);
    await stat(depart);
    const arrivee = await versNomLibre(cibleRelative, (absolu) => copyFile(depart, absolu, constants.COPYFILE_EXCL));
    await unlink(depart);
    return arrivee;
  }

  return {
    cheminAbsolu,

    /**
     * Écrit le justificatif d'une dépense. Contrôle le fichier, n'écrase rien.
     * @returns {Promise<{ nomOrigine: string, cheminRelatif: string, taille: number, typeMime: string }>}
     */
    async enregistrerDocument({ tampon, nomOrigine, typeMime, annee, idDepense }) {
      verifierFichier({ nomOrigine, typeMime, taille: tampon.length });
      const voulu = cheminDocument(annee, idDepense, nomOrigine);
      const cheminRelatif = await versNomLibre(voulu, (absolu) => writeFile(absolu, tampon, { flag: 'wx' }));
      return { nomOrigine, cheminRelatif, taille: tampon.length, typeMime: typeMimeSur(typeMime) };
    },

    /**
     * Retire un justificatif de la circulation sans jamais le détruire.
     * @returns {Promise<string>} chemin relatif où il repose désormais
     */
    async mettreAuRebut(cheminRelatif) {
      const [annee] = cheminRelatif.split('/');
      const cible = cheminRebut(annee, path.posix.basename(cheminRelatif), new Date());
      return deplacer(cheminRelatif, cible);
    },

    /** Range le fichier dans le dossier d'une autre année ; rend son nouveau chemin relatif. */
    async deplacerVersAnnee(cheminRelatif, nouvelleAnnee) {
      if (typeof nouvelleAnnee !== 'string' || !SEGMENT_SUR.test(nouvelleAnnee)) {
        throw erreurValidation('Valeur de annee refusée.', { champ: 'annee' });
      }
      const [anneeActuelle] = cheminRelatif.split('/');
      if (anneeActuelle === nouvelleAnnee) return cheminRelatif;
      return deplacer(cheminRelatif, `${nouvelleAnnee}/${path.posix.basename(cheminRelatif)}`);
    },

    /**
     * Envoie le justificatif en téléchargement ou, avec `apercu`, pour l'afficher dans la page
     * (images et PDF seulement, voir `typeApercu`). Ne suppose rien du rôle de
     * l'appelant : l'autorisation est faite en amont, par la route.
     * @param {import('fastify').FastifyReply} reponse
     * @param {{ nomOrigine: string, cheminRelatif: string, typeMime: string }} document
     * @param {{ apercu?: boolean }} [options]
     */
    async servirDocument(reponse, document, { apercu = false } = {}) {
      const typeAffichable = apercu ? typeApercu(document.nomOrigine) : null;
      let taille;
      try {
        ({ size: taille } = await stat(cheminAbsolu(document.cheminRelatif)));
      } catch (erreur) {
        if (erreur?.code === 'ENOENT') throw erreurIntrouvable('Le fichier de ce justificatif est introuvable sur le serveur.');
        throw erreur;
      }
      return reponse
        .header('Content-Type', typeAffichable ?? typeMimeSur(document.typeMime))
        .header('Content-Length', taille)
        .header('Content-Disposition', `${typeAffichable ? 'inline' : 'attachment'}; filename*=UTF-8''${encoderNom(document.nomOrigine)}`)
        .header('X-Content-Type-Options', 'nosniff')
        .send(createReadStream(cheminAbsolu(document.cheminRelatif)));
    },
  };
}
