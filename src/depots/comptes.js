import { normaliserIdentifiant } from '../domaine/authentification.js';
import { inserer, lireParId, modifierParId, versObjetSimple } from './commun.js';

/**
 * Dépôt des comptes. L'identifiant est stocké normalisé ; le compte reçu est déjà haché.
 * @param {import('mongodb').Db} db
 */
export function creerDepotComptes(db) {
  const collection = db.collection('comptes');
  return {
    async parIdentifiant(identifiant) {
      if (typeof identifiant !== 'string') return null;
      return versObjetSimple(await collection.findOne({ identifiant: normaliserIdentifiant(identifiant) }));
    },
    parId: (id) => lireParId(collection, id),
    async parProfesseurId(professeurId) {
      if (typeof professeurId !== 'string') return null;
      return versObjetSimple(await collection.findOne({ professeurId }));
    },
    creer: (compte) => inserer(collection, { ...compte, identifiant: normaliserIdentifiant(compte.identifiant) }),
    modifier: (id, champs) => modifierParId(collection, id, champs),
    async existeAdministrateur() {
      return (await collection.countDocuments({ role: 'administrateur' }, { limit: 1 })) > 0;
    },
  };
}
