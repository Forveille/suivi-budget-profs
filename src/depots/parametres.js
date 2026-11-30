/**
 * Dépôt des paramètres : un document unique d'identifiant `config`.
 * @param {import('mongodb').Db} db
 */
export function creerDepotParametres(db) {
  const collection = db.collection('parametres');
  return {
    async lire() {
      return collection.findOne({ _id: 'config' });
    },
    async ecrire({ anneeCourante }) {
      await collection.updateOne({ _id: 'config' }, { $set: { anneeCourante } }, { upsert: true });
    },
  };
}
