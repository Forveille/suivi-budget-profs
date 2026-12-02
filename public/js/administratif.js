import { demarrerBudgetAPart } from './budget-a-part.js';

await demarrerBudgetAPart({
  page: 'administratif',
  prefixe: 'administratif',
  budget: 'budget de l’école',
  depenses: 'dépenses de l’école',
  depense: 'dépense de l’école',
});
