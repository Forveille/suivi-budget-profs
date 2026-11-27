// Décisions des écrans d'amorçage et d'administration, sans DOM : testables depuis Node.
import { enCentimes } from './commun.js';

const MOIS_AOUT = 7; // getMonth() : janvier = 0
const ZERO_EN_EUROS = /^0+(?:[.,]0{1,2})?$/;

/** L'année scolaire change au 1er août : en juillet on est encore dans celle qui se termine. */
export function anneeScolaireDu(date) {
  const debut = date.getMonth() >= MOIS_AOUT ? date.getFullYear() : date.getFullYear() - 1;
  return `${debut}-${debut + 1}`;
}

/**
 * Saisie en euros → centimes. Zéro est admis (une dotation à 0 est légitime), pas dans `enCentimes`.
 * Rend `null` pour une saisie vide ; lève une `Error` pour une saisie illisible.
 */
export function versCentimes(saisie) {
  const texte = String(saisie ?? '').trim();
  if (texte === '') return null;
  return ZERO_EN_EUROS.test(texte) ? 0 : enCentimes(texte);
}

/** Le montant saisi diffère-t-il du montant enregistré ? Une saisie illisible compte comme un changement. */
export function montantChange(saisie, montantInitial) {
  try {
    return versCentimes(saisie) !== montantInitial;
  } catch {
    return true;
  }
}
