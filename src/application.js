import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyCookie from '@fastify/cookie';
import { ErreurApplicative } from './erreurs.js';
import { creerHookAutorisation } from './autorisation.js';
import { creerDepotAnnees } from './depots/annees.js';
import { creerDepotComptes } from './depots/comptes.js';
import { creerDepotDepenses } from './depots/depenses.js';
import { creerDepotDepensesBudget } from './depots/depenses-budget.js';
import { BUDGETS } from './domaine/budgets.js';
import { creerDepotDotations } from './depots/dotations.js';
import { creerDepotParametres } from './depots/parametres.js';
import { creerDepotProfesseurs } from './depots/professeurs.js';
import { creerDepotSessions } from './depots/sessions.js';
import { creerStockage } from './stockage.js';
import { routesBudgetAPart } from './routes/budget-a-part.js';
import { routesAmorcage } from './routes/amorcage.js';
import { routesAuthentification } from './routes/authentification.js';
import { routesAnnees } from './routes/annees.js';
import { routesCloture } from './routes/cloture.js';
import { routesDepenses } from './routes/depenses.js';
import { routesDotations } from './routes/dotations.js';
import { routesFiches } from './routes/fiches.js';
import { routesMonEspace } from './routes/mon-espace.js';
import { routesParametres } from './routes/parametres.js';
import { routesProfesseurs } from './routes/professeurs.js';
import { routesSynthese } from './routes/synthese.js';

/**
 * Journal volontairement avare : ni corps de requête, ni en-têtes, donc jamais
 * de mot de passe ni de cookie de session dans les fichiers de journalisation.
 */
export const configurationJournal = {
  serializers: {
    req: (requete) => ({ methode: requete.method, url: requete.url }),
    res: (reponse) => ({ statut: reponse.statusCode }),
  },
  redact: { paths: ['req.headers.cookie', 'req.headers.authorization', 'req.body', 'body'], remove: true },
};

const DOSSIER_PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));

const REQUETE_INVALIDE = { message: 'Requête invalide.', details: {} };

const creerDepots = (db) => (db
  ? {
    comptes: creerDepotComptes(db),
    sessions: creerDepotSessions(db),
    professeurs: creerDepotProfesseurs(db),
    parametres: creerDepotParametres(db),
    dotations: creerDepotDotations(db),
    depenses: creerDepotDepenses(db),
    depensesAdministratives: creerDepotDepensesBudget(db, 'depensesAdministratives'),
    depensesExtraScolaires: creerDepotDepensesBudget(db, 'depensesExtraScolaires'),
    annees: creerDepotAnnees(db),
  }
  : null);

/**
 * Construit l'application HTTP. `db` peut être `null` : l'application démarre
 * quand même, répond 503 sur `/api` (sauf `/api/sante`) et accepte sa base
 * plus tard via `app.definirBase(db)`.
 * `dossierDocuments` est le dossier des justificatifs ; sans lui, aucune écriture
 * de document n'est possible (jamais de dossier par défaut deviné ici).
 * @param {{ db?: import('mongodb').Db | null, secretCookie?: string, cookieSecure?: boolean, journalisation?: boolean, dossierDocuments?: string }} [options]
 * @returns {import('fastify').FastifyInstance}
 */
export function construireApplication({ db = null, secretCookie, cookieSecure = false, journalisation = false, dossierDocuments, https = null } = {}) {
  let depots = creerDepots(db);
  const obtenirDepots = () => depots;
  const stockage = creerStockage({ racine: dossierDocuments });

  // Les erreurs du cadre (adresse mal encodée, par exemple) partent avant tout
  // hook : elles doivent quand même sortir au format `{ message, details }`.
  const app = Fastify({
    // Présent (certificat PFX), le site est servi en HTTPS : voir src/configuration.js.
    ...(https ? { https } : {}),
    logger: journalisation ? configurationJournal : false,
    frameworkErrors: (erreur, requete, reponse) => {
      requete.log.warn({ err: erreur }, 'Erreur du cadre Fastify');
      return reponse.code(400).send(REQUETE_INVALIDE);
    },
  });

  app.decorate('definirBase', (nouvelleBase) => {
    depots = creerDepots(nouvelleBase);
  });
  // Réutilisable par toute route qui sert un justificatif (espace professeur compris).
  app.decorate('stockage', stockage);
  app.decorateRequest('session', null);
  app.decorateRequest('compte', null);
  app.decorateRequest('identifiantSession', null);

  app.register(fastifyCookie, { secret: secretCookie || randomBytes(32).toString('hex') });

  app.addHook('onRequest', creerHookAutorisation({ obtenirDepots }));

  app.register(async (api) => {
    api.get('/sante', async () => ({ baseConnectee: obtenirDepots() !== null }));
    api.register(routesAmorcage, { obtenirDepots });
    api.register(routesAuthentification, { obtenirDepots, cookieSecure });
    api.register(routesProfesseurs, { obtenirDepots });
    api.register(routesDotations, { obtenirDepots });
    api.register(routesDepenses, { obtenirDepots, stockage });
    for (const budget of Object.values(BUDGETS)) api.register(routesBudgetAPart, { obtenirDepots, stockage, budget });
    api.register(routesParametres, { obtenirDepots });
    api.register(routesAnnees, { obtenirDepots });
    api.register(routesFiches, { obtenirDepots });
    api.register(routesCloture, { obtenirDepots });
    api.register(routesSynthese, { obtenirDepots });
    api.register(routesMonEspace, { obtenirDepots, stockage });
    api.setNotFoundHandler(async (requete, reponse) => reponse.code(404).send({ message: 'Cette adresse n’existe pas.', details: {} }));
  }, { prefix: '/api' });

  // Pages du front, servies telles quelles. Une adresse inconnue hors de /api rend
  // une page HTML d'erreur (le gestionnaire de /api, lui, reste en JSON : sans
  // `wildcard: false`, la route générique de @fastify/static avalerait /api/*).
  app.register(fastifyStatic, { root: DOSSIER_PUBLIC, wildcard: false });
  app.setNotFoundHandler((requete, reponse) => reponse.code(404).sendFile('introuvable.html'));

  app.setErrorHandler((erreur, requete, reponse) => {
    if (erreur instanceof ErreurApplicative) {
      return reponse.code(erreur.statut).send({ message: erreur.message, details: erreur.details ?? {} });
    }
    const statut = Number(erreur.statusCode);
    if (Number.isInteger(statut) && statut >= 400 && statut < 500) {
      return reponse.code(statut).send(REQUETE_INVALIDE);
    }
    requete.log.error({ err: erreur }, 'Erreur inattendue');
    return reponse.code(500).send({ message: 'Une erreur interne est survenue.', details: {} });
  });

  return app;
}
