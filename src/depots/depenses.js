import { inserer, lireParId, modifierParId, versObjetSimple, versObjectId } from './commun.js';

/**
 * Dépôt des dépenses.
 * @param {import('mongodb').Db} db
 */
export function creerDepotDepenses(db) {
  const collection = db.collection('depenses');
  const lister = async (filtre) => (await collection.find(filtre).sort({ _id: 1 }).toArray()).map(versObjetSimple);
  return {
    lister({ annee, professeurId } = {}) {
      const filtre = {};
      if (annee !== undefined) filtre.anneeScolaire = annee;
      if (professeurId !== undefined) filtre.professeurId = professeurId;
      return lister(filtre);
    },
    parId: (id) => lireParId(collection, id),
    creer: (depense) => inserer(collection, depense),
    modifier: (id, champs) => modifierParId(collection, id, champs),
    async supprimer(id) {
      const _id = versObjectId(id);
      if (_id) await collection.deleteOne({ _id });
    },
    async anneesConnues() {
      return (await collection.distinct('anneeScolaire')).sort();
    },
    listerParProfesseur: (professeurId) => lister({ professeurId }),
  };
}
