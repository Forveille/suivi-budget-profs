import { estAnneeValide } from '../domaine/annees.js';
import { TAILLE_MAX_OCTETS, verifierFichier } from '../domaine/fichiers.js';
import { erreurValidation } from '../erreurs.js';

/**
 * Aides communes aux saisies de dépenses (professeurs et administratif) : contrôles des champs
 * reçus en multipart, lecture du corps, rangement d'un justificatif au rebut.
 */

/** Options du greffon multipart, identiques pour toutes les saisies de dépense. */
export const OPTIONS_MULTIPART = {
  defParamCharset: 'utf8',
  limits: { fileSize: TAILLE_MAX_OCTETS, files: 2, fields: 20, parts: 30 },
};

const NOM_CHAMP_FICHIER = 'justificatif';
const LONGUEUR_MAX_LIBELLE = 200;
const DATE_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const CENTIMES = /^[1-9]\d{0,15}$/;

/** Les champs reçus en multipart sont des chaînes : chaque aide les contrôle et les convertit. */
export function libelleRequis(valeur) {
  const libelle = typeof valeur === 'string' ? valeur.trim() : '';
  if (libelle === '' || libelle.length > LONGUEUR_MAX_LIBELLE) {
    throw erreurValidation(`Le champ « libelle » est obligatoire (${LONGUEUR_MAX_LIBELLE} caractères au plus).`, { champ: 'libelle' });
  }
  return libelle;
}

/** Montant en centimes : suite de chiffres uniquement, jamais de décimale, strictement positif. */
export function centimesStrictementPositifs(valeur) {
  const montant = typeof valeur === 'string' && CENTIMES.test(valeur) ? Number(valeur) : NaN;
  if (!Number.isSafeInteger(montant)) {
    throw erreurValidation('Le champ « montant » doit être un nombre entier de centimes, strictement positif.', { champ: 'montant' });
  }
  return montant;
}

/** Date de la facture, `AAAA-MM-JJ` et réellement existante. Purement informative. */
export function dateIsoRequise(valeur) {
  const correspondance = typeof valeur === 'string' ? DATE_ISO.exec(valeur) : null;
  if (correspondance) {
    const [annee, mois, jour] = correspondance.slice(1).map(Number);
    const date = new Date(Date.UTC(annee, mois - 1, jour));
    if (date.getUTCFullYear() === annee && date.getUTCMonth() === mois - 1 && date.getUTCDate() === jour) return valeur;
  }
  throw erreurValidation('Le champ « date » doit être une date de la forme « 2026-09-14 ».', { champ: 'date' });
}

export function anneeRequise(valeur) {
  if (!estAnneeValide(valeur)) {
    throw erreurValidation('Le champ « annee » doit avoir la forme « 2026 ».', { champ: 'annee' });
  }
  return valeur;
}

/** Vue d'un justificatif : le chemin disque n'en sort jamais. */
export function vueDocument(document) {
  return document ? { nomOrigine: document.nomOrigine, taille: document.taille, typeMime: document.typeMime } : null;
}

/** Range le fichier au rebut ; une panne ici ne doit pas masquer l'erreur d'origine. */
export async function rebutSansMasquer(stockage, requete, cheminRelatif) {
  try {
    await stockage.mettreAuRebut(cheminRelatif);
  } catch (erreur) {
    requete.log.error({ err: erreur, cheminRelatif }, 'Justificatif à ranger au rebut à la main');
  }
}

/**
 * Lit tout le corps multipart en mémoire (10 Mio au plus pour le fichier) avant
 * que quoi que ce soit ne soit écrit : la validation passe donc toujours avant le disque.
 * Les parties sont toutes consommées, même après une erreur, pour ne pas laisser
 * le client en suspens.
 * @returns {Promise<{ champs: Map<string, string>, fichier: null | { tampon: Buffer, nomOrigine: string, typeMime: string } }>}
 */
export async function lireCorps(requete) {
  if (!requete.isMultipart()) {
    throw erreurValidation('La requête doit être envoyée en multipart/form-data.', { champ: 'corps' });
  }
  const champs = new Map();
  let fichier = null;
  let refus = null;
  try {
    for await (const partie of requete.parts()) {
      if (partie.type === 'field') {
        champs.set(partie.fieldname, partie.value);
        continue;
      }
      const tampon = await partie.toBuffer();
      if (partie.fieldname !== NOM_CHAMP_FICHIER) {
        refus ??= erreurValidation(`Le fichier doit être envoyé sous le champ « ${NOM_CHAMP_FICHIER} ».`, { champ: NOM_CHAMP_FICHIER });
      } else if (partie.filename && !fichier) {
        fichier = { tampon, nomOrigine: partie.filename, typeMime: partie.mimetype };
      } else if (partie.filename) {
        refus ??= erreurValidation('Un seul justificatif par dépense.', { champ: NOM_CHAMP_FICHIER });
      }
    }
  } catch (erreur) {
    // Le greffon signale le dépassement en 413 : on le rend en 400 lisible.
    if (erreur?.code !== 'FST_REQ_FILE_TOO_LARGE') throw erreur;
    refus ??= erreurValidation(
      `Fichier trop volumineux : la limite est de ${TAILLE_MAX_OCTETS / (1024 * 1024)} Mo.`,
      { champ: 'taille' },
    );
  }
  if (refus) throw refus;
  if (fichier) verifierFichier({ nomOrigine: fichier.nomOrigine, typeMime: fichier.typeMime, taille: fichier.tampon.length });
  return { champs, fichier };
}
