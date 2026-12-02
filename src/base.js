import { MongoClient } from 'mongodb';

let client = null;

/**
 * Ouvre la connexion MongoDB et rend la base demandée.
 * @param {{ uri?: string, nomBase?: string }} [options]
 * @returns {Promise<import('mongodb').Db>}
 */
export async function connecter({ uri = 'mongodb://127.0.0.1:27018', nomBase = 'suivi-budget-profs' } = {}) {
  if (client) await fermer();
  client = new MongoClient(uri);
  await client.connect();
  return client.db(nomBase);
}

/** Index de l'époque de l'année scolaire : sur `anneeScolaire`, absent des documents, ils rejetteraient toute seconde dotation. */
const INDEX_ANCIENS = { dotations: 'professeurId_1_anneeScolaire_1', depenses: 'anneeScolaire_1_professeurId_1' };

async function supprimerIndexAnciens(db) {
  for (const [collection, nom] of Object.entries(INDEX_ANCIENS)) {
    const existants = await db.collection(collection).indexes().catch(() => []);
    if (existants.some((index) => index.name === nom)) await db.collection(collection).dropIndex(nom);
  }
}

/**
 * Crée les index nécessaires. Idempotent.
 * @param {import('mongodb').Db} db
 * @returns {Promise<void>}
 */
export async function creerIndex(db) {
  // Les anciennes dotations n'ont pas de champ « annee » : l'index unique les verrait toutes à null
  // et échouerait au premier professeur qui en a deux. On le dit plutôt que de laisser un E11000.
  if (await db.collection('dotations').findOne({ anneeScolaire: { $exists: true } }, { projection: { _id: 1 } })) {
    throw new Error('La base contient encore des données de l’ancienne année scolaire. Arrêtez l’application, lancez « npm run sauvegarde », puis « npm run passage-annee-civile -- 2026 ».');
  }
  await supprimerIndexAnciens(db);
  await db.collection('comptes').createIndex({ identifiant: 1 }, { unique: true });
  await db.collection('comptes').createIndex({ professeurId: 1 });
  await db.collection('dotations').createIndex({ professeurId: 1, annee: 1 }, { unique: true });
  await db.collection('depenses').createIndex({ annee: 1, professeurId: 1 });
  await db.collection('depensesAdministratives').createIndex({ annee: 1 });
  await db.collection('depensesExtraScolaires').createIndex({ annee: 1 });
  await db.collection('sessions').createIndex({ expireLe: 1 }, { expireAfterSeconds: 0 });
}

/**
 * Ferme la connexion ouverte par `connecter`.
 * @returns {Promise<void>}
 */
export async function fermer() {
  const courant = client;
  client = null;
  if (courant) await courant.close();
}
