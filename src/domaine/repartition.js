import { erreurValidation } from '../erreurs.js';
import { enEuros } from './montants.js';

/**
 * Taux d'une année sans précédent : 52,50 € par élève, dont 12,50 € pour l'école ; 75 % en tranche 1.
 * L'extra-scolaire (42,50 € par élève) est un budget à part, hors des 52,50 €.
 */
export const TAUX_DEFAUT = Object.freeze({ tauxParEleve: 5250, tauxAdministratif: 1250, partTranche1: 75, tauxExtraScolaire: 4250 });

/** Les taux à recopier depuis une fiche ; une fiche d'avant le taux extra-scolaire prend celui par défaut. */
export function tauxDe(fiche) {
  if (!fiche) return { ...TAUX_DEFAUT };
  return {
    tauxParEleve: fiche.tauxParEleve,
    tauxAdministratif: fiche.tauxAdministratif,
    partTranche1: fiche.partTranche1,
    tauxExtraScolaire: fiche.tauxExtraScolaire ?? TAUX_DEFAUT.tauxExtraScolaire,
  };
}

/** Les taux par élève que la gestionnaire saisit ; la part des tranches ne se saisit pas. */
export const TAUX_SAISISSABLES = Object.freeze(['tauxParEleve', 'tauxAdministratif', 'tauxExtraScolaire']);

/** Les taux saisissables d'une fiche (ceux par défaut sans fiche), pour l'affichage. */
export function vueTaux(fiche) {
  const taux = tauxDe(fiche);
  return Object.fromEntries(TAUX_SAISISSABLES.map((cle) => [cle, taux[cle]]));
}

/** Budget extra-scolaire de l'année : élèves de l'école × taux extra-scolaire ; `null` sans fiche ni élèves. */
export function budgetExtraScolaire(fiche) {
  if (!fiche || fiche.elevesEcole === null || fiche.elevesEcole === undefined) return null;
  return fiche.elevesEcole * tauxDe(fiche).tauxExtraScolaire;
}

/**
 * Partage `enveloppe` (centimes) au prorata des poids, au centime près et sans perte :
 * méthode du plus fort reste. Chacun reçoit la partie entière de sa part ; les centimes
 * restants vont un par un aux plus forts restes, l'ordre du tableau départageant les égalités.
 * @param {number} enveloppe
 * @param {Array<{ cle: string, poids: number }>} poids
 * @returns {Map<string, number>}
 */
export function partagerAuProrata(enveloppe, poids) {
  const total = poids.reduce((somme, { poids: p }) => somme + p, 0);
  const parts = new Map(poids.map(({ cle }) => [cle, 0]));
  if (total === 0) return parts;

  // Calcul en entiers : part exacte = enveloppe × poids / total, reste = (enveloppe × poids) mod total.
  const restes = poids.map(({ cle, poids: p }, rang) => {
    const produit = enveloppe * p;
    parts.set(cle, Math.floor(produit / total));
    return { cle, reste: produit % total, rang };
  });
  let restant = enveloppe - [...parts.values()].reduce((a, b) => a + b, 0);
  restes.sort((x, y) => y.reste - x.reste || x.rang - y.rang);
  for (const { cle } of restes) {
    if (restant === 0) break;
    parts.set(cle, parts.get(cle) + 1);
    restant -= 1;
  }
  return parts;
}

const effectif = (valeur) => valeur ?? 0;

/** Dotations dans l'ordre donné (nom, prénom, identifiant) ; un professeur absent de l'ordre passe à la fin. */
function ordonner(dotations, ordre) {
  const rang = new Map(ordre.map((id, index) => [id, index]));
  return [...dotations].sort((a, b) => {
    const ra = rang.get(a.professeurId) ?? Infinity;
    const rb = rang.get(b.professeurId) ?? Infinity;
    if (ra !== rb) return ra - rb;
    return a.professeurId < b.professeurId ? -1 : a.professeurId > b.professeurId ? 1 : 0;
  });
}

/**
 * Montants de l'année et parts de chaque professeur, tous dérivés des effectifs. Centimes.
 * @param {object | null} fiche fiche de l'année (`annees`)
 * Un professeur parti dans l'année (`parti`) ne reçoit pas de tranche 2 ; son reste de l'année,
 * sa tranche 1 moins ses dépenses (`depense`, centimes), s'ajoute aux 25 % de la tranche 2. Ce reste
 * est recalculé à chaque fois : il suit les effectifs de tranche 1 saisis après son départ.
 * @param {Array<{ professeurId: string, elevesTranche1: number | null, elevesTranche2: number | null, parti?: boolean, depense?: number }>} dotations
 * @param {string[]} ordre identifiants des professeurs triés (nom, prénom, identifiant)
 */
export function calculerRepartition(fiche, dotations, ordre) {
  const ordonnees = ordonner(dotations, ordre);
  const elevesTranche1Total = ordonnees.reduce((somme, d) => somme + effectif(d.elevesTranche1), 0);
  const elevesTranche2Total = ordonnees.reduce((somme, d) => somme + effectif(d.elevesTranche2), 0);
  const tranche2Repartie = elevesTranche2Total > 0;
  if (!fiche || fiche.elevesEcole === null || fiche.elevesEcole === undefined) {
    return {
      complete: false,
      montantCalcule: null,
      montantAlloue: null,
      administratif: null,
      aPartager: null,
      enveloppe1: null,
      enveloppe2: null,
      reverse: 0,
      reversements: [],
      enveloppe2Totale: null,
      elevesTranche1Total,
      elevesTranche2Total,
      tranche2Repartie,
      parts: new Map(ordonnees.map((d) => [d.professeurId, { part1: 0, part2: 0 }])),
    };
  }

  const montantCalcule = fiche.elevesEcole * fiche.tauxParEleve;
  const montantAlloue = fiche.montantAlloueForce ?? montantCalcule;
  const administratif = fiche.elevesEcole * fiche.tauxAdministratif;
  const aPartager = montantAlloue - administratif;
  if (aPartager < 0) {
    throw erreurValidation(`Le montant alloué ne couvre pas la part de l’école (${enEuros(administratif)} €).`, { champ: 'montantAlloueForce' });
  }
  const enveloppe1 = Math.floor((aPartager * fiche.partTranche1 + 50) / 100);
  const enveloppe2 = aPartager - enveloppe1;
  const parts1 = partagerAuProrata(enveloppe1, ordonnees.map((d) => ({ cle: d.professeurId, poids: effectif(d.elevesTranche1) })));
  const reversements = ordonnees
    .filter((d) => d.parti === true)
    .map((d) => ({ professeurId: d.professeurId, montant: Math.max(0, parts1.get(d.professeurId) - (d.depense ?? 0)) }))
    .filter(({ montant }) => montant > 0);
  const reverse = reversements.reduce((somme, { montant }) => somme + montant, 0);
  const enveloppe2Totale = enveloppe2 + reverse;

  const parts2 = partagerAuProrata(enveloppe2Totale, ordonnees.map((d) => ({ cle: d.professeurId, poids: effectif(d.elevesTranche2) })));

  return {
    complete: true,
    montantCalcule,
    montantAlloue,
    administratif,
    aPartager,
    enveloppe1,
    enveloppe2,
    reverse,
    reversements,
    enveloppe2Totale,
    elevesTranche1Total,
    elevesTranche2Total,
    tranche2Repartie,
    parts: new Map(ordonnees.map((d) => [d.professeurId, { part1: parts1.get(d.professeurId), part2: parts2.get(d.professeurId) }])),
  };
}
