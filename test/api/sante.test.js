import { describe, it, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { avantChaque, apresTout } from '../aide/base.js';
import { creerApplication } from '../aide/application.js';
import { configurationJournal } from '../../src/application.js';

describe('santé et base absente', () => {
  let app;
  afterEach(async () => {
    if (app) await app.close();
    app = null;
  });
  after(apresTout);

  it('GET /api/sante rend baseConnectee false quand la base est absente', async () => {
    app = creerApplication(null);
    const reponse = await app.inject({ method: 'GET', url: '/api/sante' });
    assert.equal(reponse.statusCode, 200);
    assert.deepEqual(reponse.json(), { baseConnectee: false });
  });

  it('GET /api/sante rend baseConnectee true quand la base est là', async () => {
    const db = await avantChaque();
    app = creerApplication(db);
    const reponse = await app.inject({ method: 'GET', url: '/api/sante' });
    assert.equal(reponse.statusCode, 200);
    assert.deepEqual(reponse.json(), { baseConnectee: true });
  });

  it('toute route API rend 503 et un message citant « docker compose up -d » quand la base est absente', async () => {
    app = creerApplication(null);
    const routes = [
      { method: 'GET', url: '/api/amorcage' },
      { method: 'POST', url: '/api/amorcage', payload: {} },
      { method: 'POST', url: '/api/connexion', payload: { identifiant: 'gestion', motDePasse: 'mot-de-passe-de-test' } },
      { method: 'GET', url: '/api/moi' },
      { method: 'GET', url: '/api/route-inconnue' },
    ];
    for (const route of routes) {
      const reponse = await app.inject(route);
      assert.equal(reponse.statusCode, 503, `${route.method} ${route.url}`);
      const corps = reponse.json();
      assert.match(corps.message, /docker compose up -d/);
      assert.deepEqual(corps.details, {});
    }
  });

  it('la base revient sans redémarrer le serveur', async () => {
    const db = await avantChaque();
    app = creerApplication(null);
    assert.equal((await app.inject({ method: 'GET', url: '/api/amorcage' })).statusCode, 503);
    app.definirBase(db);
    const reponse = await app.inject({ method: 'GET', url: '/api/amorcage' });
    assert.equal(reponse.statusCode, 200);
    assert.equal((await app.inject({ method: 'GET', url: '/api/sante' })).json().baseConnectee, true);
  });
});

describe('journalisation', () => {
  it('le journal ne retient ni le corps des requêtes ni l’en-tête cookie', () => {
    const requete = configurationJournal.serializers.req({
      method: 'POST',
      url: '/api/connexion',
      headers: { cookie: 'session=secret', 'content-type': 'application/json' },
      body: { motDePasse: 'mot-de-passe-de-test' },
    });
    const journalise = JSON.stringify(requete);
    assert.doesNotMatch(journalise, /secret/);
    assert.doesNotMatch(journalise, /motDePasse/);
    assert.match(journalise, /\/api\/connexion/);
  });
});
