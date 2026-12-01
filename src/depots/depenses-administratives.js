import { inserer, lireParId, modifierParId, versObjetSimple, versObjectId } from './commun.js';

/**
 * Dépôt des dépenses administratives (fournitures de l'école) : une collection à part, que
 * rien de ce qui concerne les professeurs ne lit.
 * @param {import('mongodb').Db} db
 */
export function creerDepotDepensesAdministratives(db) {
  const collection = db.collection('depensesAdministratives');
  return {
    async lister({ annee } = {}) {
      const filtre = annee === undefined ? {} : { annee };
      return (await collection.find(filtre).sort({ _id: 1 }).toArray()).map(versObjetSimple);
    },
    parId: (id) => lireParId(collection, id),
    creer: (depense) => inserer(collection, depense),
    modifier: (id, champs) => modifierParId(collection, id, champs),
    async supprimer(id) {
      const _id = versObjectId(id);
      if (_id) await collection.deleteOne({ _id });
    },
  };
}
