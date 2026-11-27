// Décisions des écrans d'amorçage et d'administration, sans DOM : testables depuis Node.
import { enCentimes, enEuros } from './commun.js';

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

// ---------------------------------------------------------------- Écran de saisie d'une dépense

/** Date locale au format `AAAA-MM-JJ` (pas `toISOString`, qui est en UTC et donne hier après minuit local). */
export function dateDuJour(date) {
  const deuxChiffres = (nombre) => String(nombre).padStart(2, '0');
  return `${date.getFullYear()}-${deuxChiffres(date.getMonth() + 1)}-${deuxChiffres(date.getDate())}`;
}

/** Pas de ligne de synthèse, ou une dotation nulle : l'année n'a rien à offrir à ce professeur. */
export function sansDotation(ligne) {
  return !ligne || ligne.dotation === 0;
}

/** « 542,30 € dont 42,30 € reportés » ; la part reportée n'est dite que lorsqu'elle existe. */
export function decrireDotation({ dotation, report }) {
  const total = `${enEuros(dotation)} €`;
  return report === 0 ? total : `${total} dont ${enEuros(report)} € reportés`;
}

/** Le montant saisi (en euros) dépasse-t-il le restant (en centimes) ? Une saisie vide ou illisible n'avertit pas. */
export function depasseLeRestant(saisie, restant) {
  try {
    const centimes = versCentimes(saisie);
    return centimes !== null && centimes > restant;
  } catch {
    return false;
  }
}
