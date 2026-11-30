import { inserer, lireParId, modifierParId, versObjetSimple } from './commun.js';

/**
 * Dépôt des professeurs.
 * @param {import('mongodb').Db} db
 */
export function creerDepotProfesseurs(db) {
  const collection = db.collection('professeurs');
  return {
    async lister({ actifsSeulement = false } = {}) {
      const filtre = actifsSeulement ? { actif: true } : {};
      const documents = await collection.find(filtre).sort({ nom: 1, prenom: 1, _id: 1 }).toArray();
      return documents.map(versObjetSimple);
    },
    parId: (id) => lireParId(collection, id),
    creer: ({ nom, prenom }) => inserer(collection, { nom, prenom, actif: true }),
    modifier: (id, champs) => modifierParId(collection, id, champs),
  };
}
