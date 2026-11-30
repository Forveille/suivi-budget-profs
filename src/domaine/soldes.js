import { anneePrecedente } from './annees.js';
import { calculerRepartition } from './repartition.js';

const PROFONDEUR_MAX = 50;

/**
 * Ajoute à chaque dotation ses parts de tranche 1 et 2 (`part1`, `part2`, en centimes),
 * calculées année par année sur toutes les dotations de l'année : le partage d'un
 * professeur dépend des effectifs de tous ses collègues.
 * @param {object[]} fiches fiches d'année (`annees`)
 * @param {object[]} dotations dotations de toutes les années utiles
 * @param {string[]} ordre identifiants des professeurs triés (nom, prénom, identifiant)
 */
export function enrichirDotations(fiches, dotations, ordre) {
  const ficheParAnnee = new Map(fiches.map((fiche) => [fiche._id, fiche]));
  const parAnnee = new Map();
  for (const dotation of dotations) {
    if (!parAnnee.has(dotation.annee)) parAnnee.set(dotation.annee, []);
    parAnnee.get(dotation.annee).push(dotation);
  }
  for (const annee of ficheParAnnee.keys()) if (!parAnnee.has(annee)) parAnnee.set(annee, []);

  const repartitions = new Map();
  for (const [annee, dotationsAnnee] of parAnnee) {
    repartitions.set(annee, calculerRepartition(ficheParAnnee.get(annee) ?? null, dotationsAnnee, ordre));
  }
  const enrichies = dotations.map((dotation) => ({
    ...dotation,
    ...(repartitions.get(dotation.annee).parts.get(dotation.professeurId) ?? { part1: 0, part2: 0 }),
  }));
  return { dotations: enrichies, repartitions };
}

/**
 * Calcule le solde de chaque année connue (dotations ou dépenses) d'un professeur.
 * Les dotations portent leurs parts calculées (`part1`, `part2`, voir `enrichirDotations`).
 * Tous les montants sont des entiers en centimes. Rien n'est stocké : le report
 * d'une année est toujours le restant réel de l'année précédente.
 * Les clés de l'objet rendu sont triées par année croissante.
 */
export function calculerSoldes(dotations, depenses) {
  const dotationParAnnee = new Map();
  for (const dotation of dotations) dotationParAnnee.set(dotation.annee, dotation);

  const depenseParAnnee = new Map();
  for (const { annee, montant } of depenses) {
    depenseParAnnee.set(annee, (depenseParAnnee.get(annee) ?? 0) + montant);
  }

  const soldes = new Map();

  function soldePour(annee, profondeur) {
    if (soldes.has(annee)) return soldes.get(annee);

    const dotationAnnee = dotationParAnnee.get(annee);
    const tranche1 = dotationAnnee?.part1 ?? 0;
    const tranche2 = dotationAnnee?.part2 ?? 0;
    const depense = depenseParAnnee.get(annee) ?? 0;
    // Reste reversé à la tranche 2 au départ du professeur : il ne lui appartient plus.
    const reverse = dotationAnnee?.reverse ?? 0;

    let report = 0;
    if (dotationAnnee?.reportActif && profondeur < PROFONDEUR_MAX) {
      const precedente = anneePrecedente(annee);
      if (dotationParAnnee.has(precedente)) report = soldePour(precedente, profondeur + 1).restant;
    }

    const dotation = tranche1 + tranche2 + report;
    const solde = { annee, tranche1, tranche2, report, dotation, depense, reverse, restant: dotation - depense - reverse };
    soldes.set(annee, solde);
    return solde;
  }

  // Du plus ancien au plus récent : l'année précédente est déjà mémoïsée, la garde ne coupe
  // donc que les cycles (année malformée) et jamais une chaîne valide.
  const annees = [...new Set([...dotationParAnnee.keys(), ...depenseParAnnee.keys()])].sort();
  return Object.fromEntries(annees.map((annee) => [annee, soldePour(annee, 0)]));
}

export function restantPour(dotations, depenses, annee) {
  return calculerSoldes(dotations, depenses)[annee]?.restant ?? 0;
}
