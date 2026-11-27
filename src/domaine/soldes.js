import { anneePrecedente } from './annees.js';

const PROFONDEUR_MAX = 50;

/**
 * Calcule le solde de chaque année connue (dotations ou dépenses) d'un professeur.
 * Tous les montants sont des entiers en centimes. Rien n'est stocké : le report
 * d'une année est toujours le restant réel de l'année précédente.
 * Les clés de l'objet rendu sont triées par année croissante.
 */
export function calculerSoldes(dotations, depenses) {
  const dotationParAnnee = new Map();
  for (const dotation of dotations) dotationParAnnee.set(dotation.anneeScolaire, dotation);

  const depenseParAnnee = new Map();
  for (const { anneeScolaire, montant } of depenses) {
    depenseParAnnee.set(anneeScolaire, (depenseParAnnee.get(anneeScolaire) ?? 0) + montant);
  }

  const soldes = new Map();

  function soldePour(annee, profondeur) {
    if (soldes.has(annee)) return soldes.get(annee);

    const dotationAnnee = dotationParAnnee.get(annee);
    const montantInitial = dotationAnnee?.montantInitial ?? 0;
    const depense = depenseParAnnee.get(annee) ?? 0;

    let report = 0;
    if (dotationAnnee?.reportActif && profondeur < PROFONDEUR_MAX) {
      const precedente = anneePrecedente(annee);
      if (dotationParAnnee.has(precedente)) report = soldePour(precedente, profondeur + 1).restant;
    }

    const dotation = montantInitial + report;
    const solde = { anneeScolaire: annee, montantInitial, report, dotation, depense, restant: dotation - depense };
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
