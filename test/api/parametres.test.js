import { describe, it, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { avantChaque, apresTout } from '../aide/base.js';
import { creerApplication, connexion, creerAdministrateur } from '../aide/application.js';

describe('routes paramètres', () => {
  let db;
  let app;
  let cookie;

  beforeEach(async () => {
    db = await avantChaque();
    app = creerApplication(db);
    const admin = await creerAdministrateur(db);
    cookie = await connexion(app, admin.identifiant, admin.motDePasse);
  });
  afterEach(async () => {
    await app.close();
  });
  after(apresTout);

  const appeler = (method, url, payload) => app.inject({ method, url, payload, headers: { cookie } });

  it('GET /api/parametres rend une année courante nulle sur base vierge', async () => {
    const reponse = await appeler('GET', '/api/parametres');
    assert.equal(reponse.statusCode, 200);
    assert.deepEqual(reponse.json(), { anneeCourante: null });
  });

  it('PUT /api/parametres fixe l’année courante et GET la relit', async () => {
    const ecriture = await appeler('PUT', '/api/parametres', { anneeCourante: '2026' });
    assert.equal(ecriture.statusCode, 200);
    assert.deepEqual(ecriture.json(), { anneeCourante: '2026' });
    assert.deepEqual((await appeler('GET', '/api/parametres')).json(), { anneeCourante: '2026' });
  });

  it('PUT /api/parametres refuse une année mal formée ou absente', async () => {
    await appeler('PUT', '/api/parametres', { anneeCourante: '2026' });
    for (const valeur of ['2026-2027', '1999', 2026, null, undefined]) {
      const reponse = await appeler('PUT', '/api/parametres', { anneeCourante: valeur });
      assert.equal(reponse.statusCode, 400, `valeur=${String(valeur)}`);
      assert.equal(reponse.json().details.champ, 'anneeCourante');
    }
    assert.equal((await appeler('GET', '/api/parametres')).json().anneeCourante, '2026');
  });

  it('PUT /api/parametres ne crée aucune dotation', async () => {
    await appeler('PUT', '/api/parametres', { anneeCourante: '2027' });
    assert.equal(await db.collection('dotations').countDocuments(), 0);
  });
});
