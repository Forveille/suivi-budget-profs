import { describe, it, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { avantChaque, apresTout } from '../aide/base.js';
import { creerApplication, connexion, creerAdministrateur, creerProfesseurAvecCompte } from '../aide/application.js';
import { ROUTES_ESPACE_PROFESSEUR, ROUTES_PROFESSEUR, ROUTES_PUBLIQUES, figureDans } from '../../src/autorisation.js';

// Quand une route factice devient réelle, elle change de liste au lieu de disparaître : le balayage 401/403 garde ainsi toutes les routes d’administration.
// Factices : routes de test enregistrées par ce fichier seul. Celle-ci existe précisément pour que le balayage ne dépende plus jamais d’une route sur le point de devenir réelle.
const ROUTES_ADMINISTRATION_FACTICES = [
  ['GET', '/api/zzz-route-de-test'],
];
// Réelles : déjà enregistrées par l’application, jamais ré-enregistrées par le test.
const ROUTES_ADMINISTRATION_REELLES = [
  ['GET', '/api/synthese'],
  ['GET', '/api/professeurs'],
  ['POST', '/api/professeurs'],
  ['PUT', '/api/professeurs/:id'],
  ['POST', '/api/professeurs/:id/compte'],
  ['POST', '/api/professeurs/:id/compte/mot-de-passe'],
  ['GET', '/api/dotations'],
  ['PUT', '/api/dotations/:professeurId'],
  ['GET', '/api/annees'],
  ['GET', '/api/annees/cloture'],
  ['POST', '/api/annees/cloture'],
  ['GET', '/api/parametres'],
  ['PUT', '/api/parametres'],
  ['GET', '/api/depenses'],
  ['POST', '/api/depenses'],
  ['PUT', '/api/depenses/:id'],
  ['DELETE', '/api/depenses/:id'],
  ['GET', '/api/depenses/:id/document'],
];
const ROUTES_ADMINISTRATION = [...ROUTES_ADMINISTRATION_FACTICES, ...ROUTES_ADMINISTRATION_REELLES];

const urlConcrete = (motif) => motif.replaceAll(/:[^/]+/g, 'valeur');

describe('autorisation', () => {
  let db;
  let app;
  let routesAppelees;

  beforeEach(async () => {
    db = await avantChaque();
    app = creerApplication(db);
    routesAppelees = [];
  });
  afterEach(async () => {
    await app.close();
  });
  after(apresTout);

  const enregistrerRoutesAdministration = () => {
    app.register(async (instance) => {
      for (const [method, url] of ROUTES_ADMINISTRATION_FACTICES) {
        instance.route({
          method,
          url,
          handler: async (requete) => {
            routesAppelees.push(`${method} ${url}`);
            return { session: requete.session };
          },
        });
      }
    });
  };

  it('sans cookie, toute route /api protégée rend 401', async () => {
    enregistrerRoutesAdministration();
    await creerAdministrateur(db);
    const protegees = [
      { method: 'GET', url: '/api/moi' },
      { method: 'POST', url: '/api/moi/mot-de-passe', payload: {} },
      { method: 'POST', url: '/api/deconnexion' },
      { method: 'GET', url: '/api/mon-espace' },
      { method: 'GET', url: '/api/route-inconnue' },
      { method: 'GET', url: '/API/moi' }, // la garde ne dépend pas de la casse du routeur
      ...ROUTES_ADMINISTRATION.map(([method, url]) => ({ method, url: urlConcrete(url), payload: {} })),
    ];
    for (const route of protegees) {
      const reponse = await app.inject(route);
      assert.equal(reponse.statusCode, 401, `${route.method} ${route.url}`);
      assert.deepEqual(Object.keys(reponse.json()).sort(), ['details', 'message']);
    }
    assert.deepEqual(routesAppelees, []);
  });

  it('un cookie forgé ou expiré rend 401, jamais 500', async () => {
    const { compte } = await creerAdministrateur(db);
    await app.ready();
    const signe = (valeur) => `session=${encodeURIComponent(app.signCookie(valeur))}`;
    const session = (identifiant, expireLe) => ({
      _id: identifiant,
      compteId: compte._id,
      role: compte.role,
      professeurId: null,
      creeLe: new Date(Date.now() - 3600000),
      expireLe,
    });

    await db.collection('sessions').insertMany([
      session('session-perimee', new Date(Date.now() - 1000)),
      session('session-vivante', new Date(Date.now() + 3600000)),
    ]);

    const cookies = [
      'session=valeur-inventee',
      'session=',
      `session=${encodeURIComponent('session-vivante.signature-bidon')}`,
      'session=session-vivante', // identifiant valable, mais non signé
      signe('session-qui-n-existe-pas'),
      signe('session-perimee'),
    ];
    for (const cookie of cookies) {
      const reponse = await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie } });
      assert.equal(reponse.statusCode, 401, cookie);
    }
    // Même identifiant de session, signé cette fois : c'est bien la signature et l'expiration qui tranchent.
    const admise = await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie: signe('session-vivante') } });
    assert.equal(admise.statusCode, 200);
  });

  it('une session dont le compte a été désactivé rend 401', async () => {
    const { compte } = await creerProfesseurAvecCompte(db);
    const cookie = await connexion(app, compte.identifiant);
    assert.equal((await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie } })).statusCode, 200);

    await db.collection('comptes').updateOne({ identifiant: compte.identifiant }, { $set: { actif: false } });
    assert.equal((await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie } })).statusCode, 401);
  });

  it('une session dont le compte a été supprimé rend 401', async () => {
    const { compte } = await creerProfesseurAvecCompte(db);
    const cookie = await connexion(app, compte.identifiant);
    await db.collection('comptes').deleteMany({});
    assert.equal((await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie } })).statusCode, 401);
  });

  it('un professeur reçoit 403 sur chaque route d’administration', async () => {
    enregistrerRoutesAdministration();
    await creerProfesseurAvecCompte(db);
    const cookie = await connexion(app, 'anne.durand');
    for (const [method, url] of ROUTES_ADMINISTRATION) {
      const reponse = await app.inject({ method, url: urlConcrete(url), headers: { cookie }, payload: {} });
      assert.equal(reponse.statusCode, 403, `${method} ${url}`);
      assert.ok(reponse.json().message.length > 0);
    }
    assert.deepEqual(routesAppelees, [], 'aucun gestionnaire de route ne doit être atteint');
  });

  it('une route /api inconnue est refusée au professeur avant le 404', async () => {
    await creerAdministrateur(db);
    await creerProfesseurAvecCompte(db);
    const cookieProfesseur = await connexion(app, 'anne.durand');
    const refus = await app.inject({ method: 'GET', url: '/api/inventee', headers: { cookie: cookieProfesseur } });
    assert.equal(refus.statusCode, 403);

    const cookieAdministrateur = await connexion(app, 'gestion');
    const inconnue = await app.inject({ method: 'GET', url: '/api/inventee', headers: { cookie: cookieAdministrateur } });
    assert.equal(inconnue.statusCode, 404);
    assert.deepEqual(Object.keys(inconnue.json()).sort(), ['details', 'message']);
  });

  it('un administrateur n’a pas accès aux routes d’espace professeur', async () => {
    await creerAdministrateur(db);
    await creerProfesseurAvecCompte(db);
    const cookieAdministrateur = await connexion(app, 'gestion');
    const cookieProfesseur = await connexion(app, 'anne.durand');
    for (const route of ROUTES_ESPACE_PROFESSEUR) {
      const [method, motif] = route.split(' ');
      const url = urlConcrete(motif);
      const refus = await app.inject({ method, url, headers: { cookie: cookieAdministrateur } });
      assert.equal(refus.statusCode, 403, route);
      const ouvert = await app.inject({ method, url, headers: { cookie: cookieProfesseur } });
      assert.notEqual(ouvert.statusCode, 403, route);
    }
  });

  it('ni l’encodage ni HEAD ne rouvrent l’espace professeur à l’administrateur', async () => {
    await creerAdministrateur(db);
    await creerProfesseurAvecCompte(db);
    const cookieAdministrateur = await connexion(app, 'gestion');
    const contournements = [
      { method: 'GET', url: '/api/%6Don-espace' },
      { method: 'HEAD', url: '/api/mon-espace' },
      { method: 'GET', url: '/api/mon-espace/' },
      { method: 'GET', url: '/api/mon-espace?tri=date' },
      { method: 'GET', url: '/api/mon-espace/depenses/%31%32/document' },
    ];
    for (const route of contournements) {
      const reponse = await app.inject({ ...route, headers: { cookie: cookieAdministrateur } });
      assert.equal(reponse.statusCode, 403, `${route.method} ${route.url}`);
    }

    const cookieProfesseur = await connexion(app, 'anne.durand');
    for (const route of contournements) {
      const reponse = await app.inject({ ...route, headers: { cookie: cookieProfesseur } });
      assert.notEqual(reponse.statusCode, 403, `${route.method} ${route.url}`);
    }
  });

  it('une adresse mal encodée est refusée en 400 au format de l’API', async () => {
    await creerAdministrateur(db);
    const cookie = await connexion(app, 'gestion');
    const reponse = await app.inject({ method: 'GET', url: '/api/%zz', headers: { cookie } });
    assert.equal(reponse.statusCode, 400);
    assert.deepEqual(Object.keys(reponse.json()).sort(), ['details', 'message']);
  });

  it('un compte qui doit changer son mot de passe est refusé ailleurs, quel que soit son rôle', async () => {
    enregistrerRoutesAdministration();
    await creerAdministrateur(db, { doitChangerMotDePasse: true });
    const cookie = await connexion(app, 'gestion');
    const refus = await app.inject({ method: 'GET', url: '/api/synthese', headers: { cookie } });
    assert.equal(refus.statusCode, 403);
    assert.match(refus.json().message, /mot de passe/i);
    assert.deepEqual(routesAppelees, []);
    assert.equal((await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie } })).statusCode, 200);
    assert.equal((await app.inject({ method: 'POST', url: '/api/deconnexion', headers: { cookie } })).statusCode, 204);
  });

  it('le hook attache la session à la requête', async () => {
    enregistrerRoutesAdministration();
    const { compte } = await creerAdministrateur(db);
    const cookie = await connexion(app, 'gestion');
    const reponse = await app.inject({ method: 'GET', url: '/api/zzz-route-de-test', headers: { cookie } });
    assert.equal(reponse.statusCode, 200);
    assert.deepEqual(reponse.json().session, { compteId: compte._id, role: 'administrateur', professeurId: null });
  });

  it('la table des routes ouvertes au professeur est exactement celle décidée', () => {
    assert.deepEqual(ROUTES_PROFESSEUR, [
      'GET /api/moi',
      'POST /api/moi/mot-de-passe',
      'POST /api/deconnexion',
      'GET /api/mon-espace',
      'GET /api/mon-espace/depenses/:id/document',
    ]);
  });

  it('la table des routes ouvertes au professeur est exhaustive', async () => {
    const routes = [];
    app.addHook('onRoute', ({ method, url }) => {
      for (const unique of Array.isArray(method) ? method : [method]) routes.push(`${unique} ${url}`);
    });
    enregistrerRoutesAdministration();
    await app.ready();
    await creerProfesseurAvecCompte(db);

    // HEAD, ajouté d'office par Fastify en face de chaque GET, est balayé aussi :
    // il lit la même table que GET, sans quoi on changerait de verbe pour passer.
    const routesApi = routes.filter((route) => route.includes(' /api/'));
    // Le balayage ne vaut que s'il a vraiment vu toutes les routes réelles : une
    // collecte vide, ou amputée, passerait sinon sans rien prouver.
    const attendues = [
      ...ROUTES_ADMINISTRATION.map(([method, url]) => `${method} ${url}`),
      ...ROUTES_PUBLIQUES,
      ...ROUTES_PROFESSEUR,
    ];
    for (const route of attendues) {
      assert.ok(routesApi.includes(route), `route non balayée : ${route} (balayées : ${routesApi.join(', ')})`);
    }

    for (const route of routesApi) {
      const [method, motif] = route.split(' ');
      const ouverte = figureDans([...ROUTES_PUBLIQUES, ...ROUTES_PROFESSEUR], method, motif);
      const cookie = await connexion(app, 'anne.durand');
      const reponse = await app.inject({ method, url: urlConcrete(motif), headers: { cookie }, payload: method === 'GET' ? undefined : {} });
      assert.equal(reponse.statusCode === 403, !ouverte, `${route} a rendu ${reponse.statusCode}`);
    }
    assert.deepEqual(routesAppelees, []);
  });
});
