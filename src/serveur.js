import 'dotenv/config';
import { construireApplication } from './application.js';
import { demarrerRedirection, lireConfiguration } from './configuration.js';
import { connecter, creerIndex, fermer } from './base.js';
import { MESSAGE_BASE_ABSENTE } from './autorisation.js';

const configuration = lireConfiguration(process.env);
const DELAI_NOUVELLE_TENTATIVE_MS = 10_000;

const app = construireApplication({
  db: null,
  secretCookie: process.env.SECRET_COOKIE,
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  journalisation: true,
  dossierDocuments: process.env.DOCUMENTS_DIR ?? './documents',
  https: configuration.https,
});

if (!process.env.SECRET_COOKIE) {
  app.log.warn('SECRET_COOKIE absent : un secret temporaire est tiré au sort, les sessions seront perdues à chaque redémarrage.');
}

/**
 * Tente une connexion à la base et la donne à l'application si elle aboutit.
 * @returns {Promise<boolean>}
 */
async function tenterConnexion() {
  try {
    const db = await connecter({ uri: process.env.MONGO_URI, nomBase: process.env.MONGO_BASE });
    await creerIndex(db);
    app.definirBase(db);
    app.log.info(`Base de données connectée (${db.databaseName}).`);
    return true;
  } catch (erreur) {
    app.log.warn(`${MESSAGE_BASE_ABSENTE} Nouvelle tentative dans ${DELAI_NOUVELLE_TENTATIVE_MS / 1000} s. (${erreur.message})`);
    return false;
  }
}

/** Réessaie jusqu'à ce que la base réponde : le serveur, lui, reste debout. */
async function boucleDeConnexion() {
  if (await tenterConnexion()) return;
  setTimeout(boucleDeConnexion, DELAI_NOUVELLE_TENTATIVE_MS).unref();
}

async function arreter() {
  await app.close();
  await fermer();
  process.exit(0);
}
process.on('SIGINT', arreter);
process.on('SIGTERM', arreter);

await app.listen({ host: configuration.hote, port: configuration.port });
// Sur l'ordinateur de l'école : http://pc-direction renvoie vers https://pc-direction.
if (configuration.https && configuration.portRedirection !== null) {
  demarrerRedirection({
    portHttps: configuration.port,
    port: configuration.portRedirection,
    hote: configuration.hote,
    avertir: (message) => app.log.warn(message),
  });
  app.log.info(`Redirection http → https sur le port ${configuration.portRedirection}.`);
}
boucleDeConnexion();
