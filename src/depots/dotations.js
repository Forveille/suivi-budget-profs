import { inserer, modifierAvecJournal, versObjetSimple } from './commun.js';

/**
 * Dépôt des dotations : effectifs de tranche 1 et 2 et choix de report d'un professeur
 * pour une année. `modifier` journalise chaque champ réellement changé.
 * @param {import('mongodb').Db} db
 */
export function creerDepotDotations(db) {
  const collection = db.collection('dotations');
  const lister = async (filtre) => (await collection.find(filtre).toArray()).map(versObjetSimple);
  const parProfesseurEtAnnee = async (professeurId, annee) =>
    versObjetSimple(await collection.findOne({ professeurId, annee }));

  return {
    listerTout: () => lister({}),
    listerParAnnee: (annee) => lister({ annee }),
    listerParProfesseur: (professeurId) => lister({ professeurId }),
    parProfesseurEtAnnee,
    enregistrer: (dotation) => inserer(collection, dotation),
    modifier: (professeurId, annee, champs, motif, maintenant = new Date()) =>
      modifierAvecJournal(collection, { professeurId, annee }, champs, motif, maintenant),
    async insererPlusieurs(dotations) {
      if (dotations.length > 0) await collection.insertMany(dotations.map((d) => ({ ...d })));
    },
    async anneesConnues() {
      return (await collection.distinct('annee')).sort();
    },
  };
}
