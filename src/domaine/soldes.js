import { calculerRepartition } from './repartition.js';

/**
 * Ajoute à chaque dotation ses parts de tranche 1 et 2 (`part1`, `part2`, en centimes),
 * calculées année par année sur toutes les dotations de l'année : le partage d'un
 * professeur dépend des effectifs de tous ses collègues. Une dotation marquée `parti` porte aussi
 * `reverse` : son reste reversé à la tranche 2, calculé avec les dépenses du professeur sur l'année.
 * @param {object[]} fiches fiches d'année (`annees`)
 * @param {object[]} dotations dotations de toutes les années utiles
 * @param {string[]} ordre identifiants des professeurs triés (nom, prénom, identifiant)
 * @param {Array<{ professeurId: string, annee: string, montant: number }>} depenses
 */
export function enrichirDotations(fiches, dotations, ordre, depenses = []) {
  const depenseDe = new Map();
  for (const { professeurId, annee, montant } of depenses) {
    const cle = `${professeurId}|${annee}`;
    depenseDe.set(cle, (depenseDe.get(cle) ?? 0) + montant);
  }
  const ficheParAnnee = new Map(fiches.map((fiche) => [fiche._id, fiche]));
  const parAnnee = new Map();
  for (const dotation of dotations) {
    if (!parAnnee.has(dotation.annee)) parAnnee.set(dotation.annee, []);
    parAnnee.get(dotation.annee).push({ ...dotation, depense: depenseDe.get(`${dotation.professeurId}|${dotation.annee}`) ?? 0 });
  }
  for (const annee of ficheParAnnee.keys()) if (!parAnnee.has(annee)) parAnnee.set(annee, []);

  const repartitions = new Map();
  for (const [annee, dotationsAnnee] of parAnnee) {
    repartitions.set(annee, calculerRepartition(ficheParAnnee.get(annee) ?? null, dotationsAnnee, ordre));
  }
  const enrichies = dotations.map((dotation) => {
    const repartition = repartitions.get(dotation.annee);
    const reversement = repartition.reversements.find((r) => r.professeurId === dotation.professeurId);
    return {
      ...dotation,
      ...(repartition.parts.get(dotation.professeurId) ?? { part1: 0, part2: 0 }),
      reverse: reversement?.montant ?? 0,
    };
  });
  return { dotations: enrichies, repartitions };
}

/**
 * Calcule le solde de chaque année connue (dotations ou dépenses) d'un professeur.
 * Les dotations portent leurs parts calculées (`part1`, `part2`, voir `enrichirDotations`).
 * Tous les montants sont des entiers en centimes. Chaque année est indépendante : aucun
 * restant ne passe d'une année à l'autre. Les clés de l'objet rendu sont triées par année croissante.
 */
export function calculerSoldes(dotations, depenses) {
  const dotationParAnnee = new Map(dotations.map((dotation) => [dotation.annee, dotation]));
  const depenseParAnnee = new Map();
  for (const { annee, montant } of depenses) {
    depenseParAnnee.set(annee, (depenseParAnnee.get(annee) ?? 0) + montant);
  }

  const annees = [...new Set([...dotationParAnnee.keys(), ...depenseParAnnee.keys()])].sort();
  return Object.fromEntries(annees.map((annee) => {
    const dotationAnnee = dotationParAnnee.get(annee);
    const tranche1 = dotationAnnee?.part1 ?? 0;
    const tranche2 = dotationAnnee?.part2 ?? 0;
    const depense = depenseParAnnee.get(annee) ?? 0;
    // Reste reversé à la tranche 2 au départ du professeur (voir `enrichirDotations`) : il ne lui
    // appartient plus, sa dotation ne compte que ce qu'il a gardé (sinon ce montant serait compté chez lui et chez les autres).
    const reverse = dotationAnnee?.reverse ?? 0;
    const dotation = tranche1 + tranche2 - reverse;
    return [annee, { annee, tranche1, tranche2, dotation, depense, reverse, restant: dotation - depense }];
  }));
}

export function restantPour(dotations, depenses, annee) {
  return calculerSoldes(dotations, depenses)[annee]?.restant ?? 0;
}
