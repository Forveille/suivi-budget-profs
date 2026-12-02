import { estEffectif } from '../domaine/cloture.js';
import { TAUX_SAISISSABLES } from '../domaine/repartition.js';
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

/** Centimes : entier sûr, positif ou nul. */
export function centimesRequis(valeur, champ) {
  if (!Number.isSafeInteger(valeur) || valeur < 0) {
    throw erreurValidation(`Le champ « ${champ} » doit être un nombre entier de centimes, positif ou nul.`, { champ });
  }
  return valeur;
}

/** Les taux par élève présents dans le corps, validés (centimes) ; les absents ne sont pas rendus. */
export function tauxSaisis(corps) {
  const taux = {};
  for (const cle of TAUX_SAISISSABLES) if (corps[cle] !== undefined) taux[cle] = centimesRequis(corps[cle], cle);
  return taux;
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
