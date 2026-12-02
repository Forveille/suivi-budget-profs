import { budgetExtraScolaire, calculerRepartition } from './repartition.js';

/**
 * Les budgets à part, hors de l'argent des professeurs. Chacun a sa collection, ses adresses
 * sous `/api/<prefixe>` et sa page ; leurs dépenses ne se mélangent jamais.
 */
export const BUDGETS = Object.freeze({
  /** Fournitures de l'école : élèves de l'école × taux de l'école, pris sur le montant alloué. */
  ecole: Object.freeze({
    prefixe: 'administratif',
    depot: 'depensesAdministratives',
    /** Taux par élève de ce budget sur la fiche d'année : la page l'affiche tel qu'appliqué. */
    cleTaux: 'tauxAdministratif',
    budgetDe: (fiche) => (fiche ? calculerRepartition(fiche, [], []).administratif : null),
    introuvable: 'Cette dépense de l’école n’existe pas.',
  }),
  /** Extra-scolaire : élèves de l'école × taux extra-scolaire, un budget à part du montant alloué. */
  extraScolaire: Object.freeze({
    prefixe: 'extra-scolaire',
    depot: 'depensesExtraScolaires',
    cleTaux: 'tauxExtraScolaire',
    budgetDe: budgetExtraScolaire,
    introuvable: 'Cette dépense extra-scolaire n’existe pas.',
  }),
});
