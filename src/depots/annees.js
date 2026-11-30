import { modifierAvecJournal } from './commun.js';

/**
 * Dépôt des fiches d'année : une par année civile, d'identifiant l'année (`"2027"`).
 * @param {import('mongodb').Db} db
 */
export function creerDepotAnnees(db) {
  const collection = db.collection('annees');
  return {
    lire: (annee) => collection.findOne({ _id: annee }),
    lister: () => collection.find({}).sort({ _id: 1 }).toArray(),
    async creer(fiche) {
      await collection.insertOne({ ...fiche });
      return collection.findOne({ _id: fiche._id });
    },
    modifier: (annee, champs, motif, maintenant = new Date()) =>
      modifierAvecJournal(collection, { _id: annee }, champs, motif, maintenant),
  };
}
