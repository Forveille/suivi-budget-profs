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
    async ecrire({ anneeScolaireCourante }) {
      await collection.updateOne({ _id: 'config' }, { $set: { anneeScolaireCourante } }, { upsert: true });
    },
  };
}
