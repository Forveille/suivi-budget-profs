import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { erreurValidation } from '../erreurs.js';

const scryptAsynchrone = promisify(scrypt);

export const ECHECS_AVANT_BLOCAGE = 5;
export const DUREE_BLOCAGE_MINUTES = 15;
export const LONGUEUR_MINIMALE_MOT_DE_PASSE = 12;

const OCTETS_SEL = 16;
const OCTETS_CLE = 64;
const PARAMETRES_SCRYPT = { N: 16384, r: 8, p: 1 };
const FORMAT_HEXADECIMAL = /^[0-9a-f]+$/i;

const estChaine = (valeur) => typeof valeur === 'string';

/**
 * Refuse un mot de passe trop court ou qui n'est pas une chaîne. La longueur
 * est le seul critère, volontairement.
 * @param {string} motDePasse
 * @throws {ErreurApplicative} 400
 */
export function verifierForceMotDePasse(motDePasse) {
  if (!estChaine(motDePasse) || motDePasse.length < LONGUEUR_MINIMALE_MOT_DE_PASSE) {
    throw erreurValidation(
      `Le mot de passe doit contenir au moins ${LONGUEUR_MINIMALE_MOT_DE_PASSE} caractères.`,
      { longueurMinimale: LONGUEUR_MINIMALE_MOT_DE_PASSE },
    );
  }
}

/**
 * Hache un mot de passe avec scrypt et un sel aléatoire propre au compte.
 * @param {string} motDePasse
 * @returns {Promise<{ motDePasseHache: string, sel: string }>} chaînes hexadécimales
 */
export async function hacherMotDePasse(motDePasse) {
  if (!estChaine(motDePasse)) {
    throw erreurValidation('Le mot de passe doit être une chaîne de caractères.');
  }
  const sel = randomBytes(OCTETS_SEL);
  const cle = await scryptAsynchrone(motDePasse, sel, OCTETS_CLE, PARAMETRES_SCRYPT);
  return { motDePasseHache: cle.toString('hex'), sel: sel.toString('hex') };
}

/**
 * Vérifie un mot de passe en temps constant. Ne lève jamais : toute entrée
 * invalide ou corrompue rend false.
 * @param {string} motDePasse
 * @param {string} motDePasseHache hexadécimal
 * @param {string} sel hexadécimal
 * @returns {Promise<boolean>}
 */
export async function verifierMotDePasse(motDePasse, motDePasseHache, sel) {
  try {
    if (!estChaine(motDePasse) || !estChaine(motDePasseHache) || !estChaine(sel)) return false;
    if (!FORMAT_HEXADECIMAL.test(motDePasseHache) || !FORMAT_HEXADECIMAL.test(sel)) return false;
    const attendu = Buffer.from(motDePasseHache, 'hex');
    const selBinaire = Buffer.from(sel, 'hex');
    if (attendu.length !== OCTETS_CLE || selBinaire.length !== OCTETS_SEL) return false;
    const calcule = await scryptAsynchrone(motDePasse, selBinaire, OCTETS_CLE, PARAMETRES_SCRYPT);
    return timingSafeEqual(calcule, attendu);
  } catch {
    return false;
  }
}

/**
 * Propose un identifiant de connexion « prenom.nom », sans accents.
 * @param {string} prenom
 * @param {string} nom
 * @returns {string}
 */
export function identifiantPropose(prenom, nom) {
  const simplifier = (texte) => String(texte)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${simplifier(prenom)}.${simplifier(nom)}`;
}

/**
 * Rend la recherche d'un identifiant insensible à la casse et aux espaces de bord.
 * @param {string} identifiant
 * @returns {string}
 */
export function normaliserIdentifiant(identifiant) {
  return identifiant.trim().toLowerCase();
}

/**
 * Dit si un compte est bloqué à l'instant `maintenant`. Débloqué dès l'instant
 * exact de `bloqueJusqua`.
 * @param {{ echecsConsecutifs: number, bloqueJusqua?: Date | null }} compte
 * @param {Date} maintenant
 * @returns {{ bloque: boolean, bloqueJusqua: Date | null }}
 */
export function evaluerBlocage({ bloqueJusqua }, maintenant) {
  if (bloqueJusqua && bloqueJusqua.getTime() > maintenant.getTime()) {
    return { bloque: true, bloqueJusqua };
  }
  return { bloque: false, bloqueJusqua: null };
}

/**
 * Nouvel état du compte après un échec de connexion.
 * @param {{ echecsConsecutifs: number }} compte
 * @param {Date} maintenant
 * @returns {{ echecsConsecutifs: number, bloqueJusqua: Date | null }}
 */
export function apresEchec({ echecsConsecutifs }, maintenant) {
  const total = echecsConsecutifs + 1;
  if (total >= ECHECS_AVANT_BLOCAGE) {
    // Le blocage réarme le compteur : la période de blocage, pas le total à vie, décide du prochain blocage.
    return { echecsConsecutifs: 0, bloqueJusqua: new Date(maintenant.getTime() + DUREE_BLOCAGE_MINUTES * 60 * 1000) };
  }
  return { echecsConsecutifs: total, bloqueJusqua: null };
}
