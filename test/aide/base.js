import { connecter, creerIndex, fermer } from '../../src/base.js';

const URI = process.env.MONGO_URI ?? 'mongodb://127.0.0.1:27018';
const NOM_BASE_TEST = process.env.MONGO_BASE_TEST ?? 'suivi-budget-profs-test';
const COLLECTIONS = ['professeurs', 'comptes', 'sessions', 'dotations', 'depenses', 'parametres', 'annees', 'depensesAdministratives', 'depensesExtraScolaires'];

/**
 * Connecte la base de test, vide les huit collections et recrée les index.
 * @returns {Promise<import('mongodb').Db>}
 */
export async function avantChaque() {
  if (!NOM_BASE_TEST.endsWith('-test')) {
    throw new Error(`Refus de vider la base "${NOM_BASE_TEST}" : le nom d'une base de test doit se terminer par "-test".`);
  }
  const db = await connecter({ uri: URI, nomBase: NOM_BASE_TEST });
  await Promise.all(COLLECTIONS.map((nom) => db.collection(nom).deleteMany({})));
  await creerIndex(db);
  return db;
}

/** Ferme la connexion ouverte par `avantChaque`. */
export async function apresTout() {
  await fermer();
}
