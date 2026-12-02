import { inserer, lireParId, modifierParId, versObjetSimple, versObjectId } from './commun.js';

/**
 * Dépôt des dépenses d'un budget à part (école, extra-scolaire) : chaque budget a sa propre
 * collection, que rien de ce qui concerne les professeurs ne lit.
 * @param {import('mongodb').Db} db
 * @param {string} nomCollection
 */
export function creerDepotDepensesBudget(db, nomCollection) {
  const collection = db.collection(nomCollection);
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
