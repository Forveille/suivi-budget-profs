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
    assert.deepEqual(reponse.json(), { anneeScolaireCourante: null });
  });

  it('PUT /api/parametres fixe l’année courante et GET la relit', async () => {
    const ecriture = await appeler('PUT', '/api/parametres', { anneeScolaireCourante: '2026-2027' });
    assert.equal(ecriture.statusCode, 200);
    assert.deepEqual(ecriture.json(), { anneeScolaireCourante: '2026-2027' });
    assert.deepEqual((await appeler('GET', '/api/parametres')).json(), { anneeScolaireCourante: '2026-2027' });
  });

  it('PUT /api/parametres refuse une année mal formée ou absente', async () => {
    await appeler('PUT', '/api/parametres', { anneeScolaireCourante: '2026-2027' });
    for (const valeur of ['2026', '2026-2028', 2026, null, undefined]) {
      const reponse = await appeler('PUT', '/api/parametres', { anneeScolaireCourante: valeur });
      assert.equal(reponse.statusCode, 400, `valeur=${String(valeur)}`);
      assert.equal(reponse.json().details.champ, 'anneeScolaireCourante');
    }
    assert.equal((await appeler('GET', '/api/parametres')).json().anneeScolaireCourante, '2026-2027');
  });

  it('PUT /api/parametres ne crée aucune dotation', async () => {
    await appeler('PUT', '/api/parametres', { anneeScolaireCourante: '2027-2028' });
    assert.equal(await db.collection('dotations').countDocuments(), 0);
  });
});
