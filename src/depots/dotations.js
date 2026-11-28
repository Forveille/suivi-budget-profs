import { inserer, versObjetSimple } from './commun.js';

/**
 * Dépôt des dotations. `modifier` journalise chaque champ réellement changé.
 * @param {import('mongodb').Db} db
 */
export function creerDepotDotations(db) {
  const collection = db.collection('dotations');
  const lister = async (filtre) => (await collection.find(filtre).toArray()).map(versObjetSimple);
  const parProfesseurEtAnnee = async (professeurId, annee) =>
    versObjetSimple(await collection.findOne({ professeurId, anneeScolaire: annee }));

  return {
    listerParAnnee: (annee) => lister({ anneeScolaire: annee }),
    listerParProfesseur: (professeurId) => lister({ professeurId }),
    parProfesseurEtAnnee,
    enregistrer: (dotation) => inserer(collection, dotation),
    async modifier(professeurId, annee, champs, motif, maintenant = new Date()) {
      const actuelle = await collection.findOne({ professeurId, anneeScolaire: annee });
      if (!actuelle) return null;
      const entrees = Object.entries(champs)
        .filter(([champ, valeur]) => actuelle[champ] !== valeur)
        .map(([champ, nouvelleValeur]) => ({
          date: maintenant,
          champ,
          ancienneValeur: actuelle[champ],
          nouvelleValeur,
          motif,
        }));
      if (entrees.length > 0) {
        await collection.updateOne(
          { _id: actuelle._id },
          { $set: champs, $push: { modifications: { $each: entrees } } },
        );
      }
      return parProfesseurEtAnnee(professeurId, annee);
    },
    async insererPlusieurs(dotations) {
      if (dotations.length > 0) await collection.insertMany(dotations.map((d) => ({ ...d })));
    },
    async anneesConnues() {
      return (await collection.distinct('anneeScolaire')).sort();
    },
  };
}
