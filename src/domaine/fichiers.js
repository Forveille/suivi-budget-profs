import { erreurValidation } from '../erreurs.js';

export const TAILLE_MAX_OCTETS = 10 * 1024 * 1024;
export const EXTENSIONS_AUTORISEES = new Set(['pdf', 'jpg', 'jpeg', 'png', 'docx', 'xlsx']);

const SEGMENT_SUR = /^[A-Za-z0-9_-]+$/;
const EXTENSION_FINALE = /\.([A-Za-z0-9]+)$/;

function detacherExtension(nom) {
  const correspondance = EXTENSION_FINALE.exec(nom);
  if (!correspondance) return { base: nom, extension: '' };
  return { base: nom.slice(0, correspondance.index), extension: correspondance[1].toLowerCase() };
}

/** Les justificatifs qu'un navigateur sait afficher dans la page : extension → type envoyé. */
const TYPES_APERCU = Object.freeze({ pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' });

/**
 * Le type sous lequel afficher un justificatif dans la page (aperçu), ou `null` s'il ne s'affiche pas
 * (Word, Excel) et reste en téléchargement. Tiré de l'extension, vérifiée à l'envoi, et jamais du type
 * déclaré par le navigateur : un fichier ne s'affiche ainsi que comme une image ou un PDF.
 */
export function typeApercu(nomOrigine) {
  return TYPES_APERCU[detacherExtension(String(nomOrigine ?? '')).extension] ?? null;
}

export function assainirNomFichier(nom) {
  const { base, extension } = detacherExtension(nom);
  const assaini = base
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const corps = assaini === '' ? 'document' : assaini;
  return extension === '' ? corps : `${corps}.${extension}`;
}

export function verifierFichier({ nomOrigine, taille }) {
  const { extension } = detacherExtension(nomOrigine);
  if (!EXTENSIONS_AUTORISEES.has(extension)) {
    const libelle = extension === '' ? 'aucune extension' : `l’extension « .${extension} »`;
    throw erreurValidation(
      `Type de fichier refusé (${libelle}). Extensions autorisées : ${[...EXTENSIONS_AUTORISEES].join(', ')}.`,
      { champ: 'extension' },
    );
  }
  if (!Number.isFinite(taille) || taille < 0) {
    throw erreurValidation('Taille de fichier invalide.', { champ: 'taille' });
  }
  if (taille > TAILLE_MAX_OCTETS) {
    // Arrondi par excès : un fichier au-dessus de la limite ne doit jamais s'afficher « 10,00 Mo ».
    const mo = (Math.ceil((taille * 100) / (1024 * 1024)) / 100).toFixed(2).replace('.', ',');
    throw erreurValidation(
      `Fichier trop volumineux (${mo} Mo) : la limite est de ${TAILLE_MAX_OCTETS / (1024 * 1024)} Mo.`,
      { champ: 'taille' },
    );
  }
}

function verifierSegment(valeur, champ) {
  if (typeof valeur !== 'string' || !SEGMENT_SUR.test(valeur)) {
    throw erreurValidation(
      `Valeur de ${champ} refusée : seuls les lettres, chiffres, « - » et « _ » sont admis.`,
      { champ },
    );
  }
}

export function cheminDocument(annee, idDepense, nomOrigine) {
  verifierSegment(annee, 'annee');
  verifierSegment(idDepense, 'idDepense');
  return `${annee}/${idDepense}-${assainirNomFichier(nomOrigine)}`;
}

function horodatageTriable(date) {
  const deux = (n) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}${deux(date.getUTCMonth() + 1)}${deux(date.getUTCDate())}`
    + `-${deux(date.getUTCHours())}${deux(date.getUTCMinutes())}${deux(date.getUTCSeconds())}`;
}

export function cheminRebut(annee, nomOrigine, horodatage) {
  verifierSegment(annee, 'annee');
  return `${annee}/supprimes/${horodatageTriable(horodatage)}-${assainirNomFichier(nomOrigine)}`;
}
