import { erreurValidation } from '../erreurs.js';

const ESPACES = /[ \u00a0\u202f]/g;
const FORMAT_MONTANT = /^(\d+)(?:[.,](\d{1,2}))?$/;

export function enCentimes(saisie) {
  const texte = typeof saisie === 'number' ? String(saisie) : saisie;
  if (typeof texte !== 'string') throw erreurValidation('Montant invalide.');
  const correspondance = FORMAT_MONTANT.exec(texte.replace(ESPACES, ''));
  if (!correspondance) throw erreurValidation(`Montant invalide : « ${texte} ».`);
  const [, euros, decimales = ''] = correspondance;
  const centimes = Number(euros) * 100 + Number(decimales.padEnd(2, '0'));
  if (!Number.isSafeInteger(centimes) || centimes <= 0)
    throw erreurValidation('Le montant doit être strictement positif.');
  return centimes;
}

export function enEuros(centimes) {
  if (!Number.isSafeInteger(centimes))
    throw erreurValidation('Montant en centimes invalide.');
  const signe = centimes < 0 ? '-' : '';
  const absolu = Math.abs(centimes);
  const euros = String(Math.floor(absolu / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
  const reste = String(absolu % 100).padStart(2, '0');
  return `${signe}${euros},${reste}`;
}
