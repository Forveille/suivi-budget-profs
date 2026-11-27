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

/**
 * Crée les index nécessaires. Idempotent.
 * @param {import('mongodb').Db} db
 * @returns {Promise<void>}
 */
export async function creerIndex(db) {
  await db.collection('comptes').createIndex({ identifiant: 1 }, { unique: true });
  await db.collection('comptes').createIndex({ professeurId: 1 });
  await db.collection('dotations').createIndex({ professeurId: 1, anneeScolaire: 1 }, { unique: true });
  await db.collection('depenses').createIndex({ anneeScolaire: 1, professeurId: 1 });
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
