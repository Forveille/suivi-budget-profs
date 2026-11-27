import { randomBytes } from 'node:crypto';

const MS_PAR_HEURE = 3600 * 1000;

/**
 * Dépôt des sessions. L'identifiant est une chaîne aléatoire imprévisible (valeur du cookie).
 * @param {import('mongodb').Db} db
 */
export function creerDepotSessions(db) {
  const collection = db.collection('sessions');
  return {
    async creer({ compteId, role, professeurId, dureeHeures, maintenant = new Date() }) {
      const session = {
        _id: randomBytes(32).toString('hex'),
        compteId,
        role,
        professeurId,
        creeLe: maintenant,
        expireLe: new Date(maintenant.getTime() + dureeHeures * MS_PAR_HEURE),
      };
      await collection.insertOne({ ...session });
      return session;
    },
    parId: (id) => collection.findOne({ _id: id }),
    async supprimer(id) {
      await collection.deleteOne({ _id: id });
    },
    async supprimerParCompte(compteId) {
      await collection.deleteMany({ compteId });
    },
  };
}
