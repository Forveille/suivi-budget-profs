import { anneeSuivante } from './annees.js';
import { restantPour } from './soldes.js';
import { erreurConflit, erreurValidation } from '../erreurs.js';

/**
 * Prépare l'écran de clôture : un professeur actif par ligne, avec son restant réel
 * sur l'année source et le montant proposé pour l'année suivante (le montantInitial
 * de l'année source, ou 0). Montants en centimes.
 */
export function preparerCloture({ anneeSource, professeurs, dotationsParProfesseur, depensesParProfesseur }) {
  const lignes = professeurs
    .filter((professeur) => professeur.actif)
    .map(({ _id, nom, prenom }) => {
      const dotations = dotationsParProfesseur[_id] ?? [];
      const depenses = depensesParProfesseur[_id] ?? [];
      const dotationSource = dotations.find((dotation) => dotation.anneeScolaire === anneeSource);
      return {
        professeurId: _id,
        nom,
        prenom,
        restant: restantPour(dotations, depenses, anneeSource),
        montantPropose: dotationSource?.montantInitial ?? 0,
      };
    });

  return { anneeSource, anneeCible: anneeSuivante(anneeSource), lignes };
}

/**
 * Construit les dotations de l'année cible. On enregistre le choix de report (booléen),
 * jamais un montant : le report est dérivé à la lecture par soldes.js.
 */
export function construireDotations({ anneeCible, choix, dotationsExistantes, maintenant = new Date() }) {
  if (dotationsExistantes.length > 0) {
    throw erreurConflit(`L'année ${anneeCible} possède déjà des dotations.`, { anneeCible });
  }

  const dejaVus = new Set();
  for (const { professeurId, montantInitial, reportActif } of choix) {
    if (!professeurId || dejaVus.has(professeurId)) {
      throw erreurValidation('Chaque choix doit désigner un professeur distinct.', { professeurId });
    }
    dejaVus.add(professeurId);
    if (!Number.isInteger(montantInitial) || montantInitial < 0) {
      throw erreurValidation('Le montant doit être un entier positif ou nul, en centimes.', { professeurId, montantInitial });
    }
    if (typeof reportActif !== 'boolean') {
      throw erreurValidation('Le choix de report doit être un booléen.', { professeurId });
    }
  }

  return choix.map(({ professeurId, montantInitial, reportActif }) => ({
    professeurId,
    anneeScolaire: anneeCible,
    montantInitial,
    reportActif,
    modifications: [],
    creeLe: maintenant,
  }));
}
