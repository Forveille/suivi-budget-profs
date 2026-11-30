import { calculerSoldes, enrichirDotations } from '../domaine/soldes.js';

/**
 * Charge en masse ce dont tout calcul de montant a besoin : le partage d'une année dépend
 * des effectifs de tous les professeurs, et le report d'une année du restant de la précédente.
 * `ordre` (nom, prénom, identifiant) départage les égalités du partage, toujours de la même façon.
 */
export async function chargerCalculs(depots) {
  const [professeurs, fiches, dotationsBrutes, depenses] = await Promise.all([
    depots.professeurs.lister(),
    depots.annees.lister(),
    depots.dotations.listerTout(),
    depots.depenses.lister(),
  ]);
  const { dotations, repartitions } = enrichirDotations(fiches, dotationsBrutes, professeurs.map((professeur) => professeur._id));
  return { professeurs, fiches, dotations, repartitions, depenses };
}

/** Soldes année par année d'un professeur, à partir d'un chargement de `chargerCalculs`. */
export function soldesDe(calculs, professeurId) {
  return calculerSoldes(
    calculs.dotations.filter((dotation) => dotation.professeurId === professeurId),
    calculs.depenses.filter((depense) => depense.professeurId === professeurId),
  );
}
