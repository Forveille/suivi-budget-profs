import { anneeSuivante } from './annees.js';
import { restantPour } from './soldes.js';
import { TAUX_DEFAUT, calculerRepartition } from './repartition.js';
import { erreurConflit, erreurValidation } from '../erreurs.js';

/** Un effectif d'élèves : entier positif ou nul, ou `null` (non saisi). */
export function estEffectif(valeur) {
  return valeur === null || (Number.isSafeInteger(valeur) && valeur >= 0);
}

/**
 * Prépare l'écran de création de l'année suivante : un professeur actif par ligne, avec
 * son restant réel sur l'année source (dotations enrichies de leurs parts) et son effectif
 * de tranche 1 proposé (celui de l'année source, ou `null`). Montants en centimes.
 */
export function preparerCloture({ anneeSource, professeurs, dotationsParProfesseur, depensesParProfesseur, ficheSource }) {
  const lignes = professeurs
    .filter((professeur) => professeur.actif)
    .map(({ _id, nom, prenom }) => {
      const dotations = dotationsParProfesseur[_id] ?? [];
      const depenses = depensesParProfesseur[_id] ?? [];
      const dotationSource = dotations.find((dotation) => dotation.annee === anneeSource);
      return {
        professeurId: _id,
        nom,
        prenom,
        restant: restantPour(dotations, depenses, anneeSource),
        elevesTranche1Propose: dotationSource?.elevesTranche1 ?? null,
      };
    });

  return {
    anneeSource,
    anneeCible: anneeSuivante(anneeSource),
    elevesEcolePropose: ficheSource?.elevesEcole ?? null,
    lignes,
  };
}

/**
 * Construit la fiche et les dotations de l'année cible. On enregistre les effectifs et le
 * choix de report, jamais un montant : tout est dérivé à la lecture. Les taux sont recopiés
 * de l'année source, ou pris par défaut.
 */
export function construireAnnee({ anneeCible, elevesEcole, montantAlloueForce, choix, ficheExistante, dotationsExistantes, ficheSource, maintenant = new Date() }) {
  if (ficheExistante || dotationsExistantes.length > 0) {
    throw erreurConflit(`L'année ${anneeCible} existe déjà.`, { anneeCible });
  }
  if (!Number.isSafeInteger(elevesEcole) || elevesEcole < 0) {
    throw erreurValidation('Le nombre d’élèves de l’école doit être un nombre entier, positif ou nul.', { champ: 'elevesEcole' });
  }
  if (montantAlloueForce !== null && (!Number.isSafeInteger(montantAlloueForce) || montantAlloueForce < 0)) {
    throw erreurValidation('Le montant alloué doit être un nombre entier de centimes, positif ou nul.', { champ: 'montantAlloueForce' });
  }

  const dejaVus = new Set();
  for (const { professeurId, elevesTranche1, reportActif } of choix) {
    if (!professeurId || dejaVus.has(professeurId)) {
      throw erreurValidation('Chaque choix doit désigner un professeur distinct.', { professeurId });
    }
    dejaVus.add(professeurId);
    if (!estEffectif(elevesTranche1)) {
      throw erreurValidation('Le champ « elevesTranche1 » doit être un nombre entier d’élèves, positif ou nul.', { professeurId, champ: 'elevesTranche1' });
    }
    if (typeof reportActif !== 'boolean') {
      throw erreurValidation('Le choix de report doit être un booléen.', { professeurId });
    }
  }

  const taux = ficheSource
    ? { tauxParEleve: ficheSource.tauxParEleve, tauxAdministratif: ficheSource.tauxAdministratif, partTranche1: ficheSource.partTranche1 }
    : { ...TAUX_DEFAUT };
  const fiche = { _id: anneeCible, elevesEcole, montantAlloueForce, ...taux, modifications: [], creeLe: maintenant };
  // Lève si le montant forcé ne couvre pas l'administratif : rien n'est construit.
  calculerRepartition(fiche, [], []);

  const dotations = choix.map(({ professeurId, elevesTranche1, reportActif }) => ({
    professeurId,
    annee: anneeCible,
    elevesTranche1,
    elevesTranche2: null,
    reportActif,
    modifications: [],
    creeLe: maintenant,
  }));
  return { fiche, dotations };
}
