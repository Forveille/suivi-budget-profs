import { estEffectif } from '../domaine/cloture.js';
import { erreurValidation } from '../erreurs.js';

/** Corps de requête en objet, jamais `null` ni tableau. */
export const corpsDe = (requete) => (requete.body !== null && typeof requete.body === 'object' && !Array.isArray(requete.body) ? requete.body : {});

/** Effectif d'élèves : entier positif ou nul, ou `null` pour « vide ». */
export function effectifRequis(valeur, champ) {
  if (!estEffectif(valeur)) {
    throw erreurValidation(`Le champ « ${champ} » doit être un nombre entier d’élèves, positif ou nul.`, { champ });
  }
  return valeur;
}

/** Booléen strict : '0' ou 'false' venus d'un formulaire sont refusés, jamais interprétés. */
export function booleenRequis(valeur, champ) {
  if (typeof valeur !== 'boolean') throw erreurValidation(`Le champ « ${champ} » doit être vrai ou faux.`, { champ });
  return valeur;
}

/** Centimes : entier sûr, positif ou nul. */
export function centimesRequis(valeur, champ) {
  if (!Number.isSafeInteger(valeur) || valeur < 0) {
    throw erreurValidation(`Le champ « ${champ} » doit être un nombre entier de centimes, positif ou nul.`, { champ });
  }
  return valeur;
}

export function motifRequis(valeur) {
  if (typeof valeur !== 'string' || valeur.trim() === '') {
    throw erreurValidation('Un motif est obligatoire pour modifier une valeur déjà saisie.', { champ: 'motif' });
  }
  return valeur.trim();
}

/**
 * Le motif n'est exigé que si une valeur déjà saisie (non nulle) change ; remplir une valeur
 * vide n'en demande pas. Rend le motif nettoyé, ou `null` s'il n'est ni exigé ni fourni.
 */
export function motifSiNecessaire(actuel, champs, motif) {
  const exige = Object.entries(champs).some(([champ, valeur]) => (actuel?.[champ] ?? null) !== null && actuel[champ] !== valeur);
  if (exige) return motifRequis(motif);
  return typeof motif === 'string' && motif.trim() !== '' ? motif.trim() : null;
}
