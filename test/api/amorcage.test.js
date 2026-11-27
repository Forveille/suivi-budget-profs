import { describe, it, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { avantChaque, apresTout } from '../aide/base.js';
import { creerApplication, connexion, creerAdministrateur, MOT_DE_PASSE_VALIDE } from '../aide/application.js';
import { anneeScolairePour } from '../../src/domaine/annees.js';

describe('amorçage', () => {
  let db;
  let app;
  const ANNEE = anneeScolairePour(new Date());

  beforeEach(async () => {
    db = await avantChaque();
    app = creerApplication(db);
  });
  afterEach(async () => {
    await app.close();
  });
  after(apresTout);

  const amorcer = (payload) => app.inject({ method: 'POST', url: '/api/amorcage', payload });

  it('GET /api/amorcage rend necessaire true sur base vierge', async () => {
    const reponse = await app.inject({ method: 'GET', url: '/api/amorcage' });
    assert.equal(reponse.statusCode, 200);
    assert.deepEqual(reponse.json(), { necessaire: true });
  });

  it('POST /api/amorcage crée l’année courante et le compte administrateur', async () => {
    const reponse = await amorcer({ anneeScolaire: ANNEE, identifiant: 'Gestion', motDePasse: MOT_DE_PASSE_VALIDE });
    assert.equal(reponse.statusCode, 201);
    assert.deepEqual(reponse.json(), { identifiant: 'gestion', role: 'administrateur', anneeScolaire: ANNEE });

    const parametres = await db.collection('parametres').findOne({ _id: 'config' });
    assert.equal(parametres.anneeScolaireCourante, ANNEE);

    const compte = await db.collection('comptes').findOne({ role: 'administrateur' });
    assert.equal(compte.identifiant, 'gestion');
    assert.equal(compte.actif, true);
    assert.equal(compte.doitChangerMotDePasse, false);
    assert.equal(compte.professeurId, null);
    assert.equal(compte.echecsConsecutifs, 0);
    assert.ok(compte.motDePasseHache.length > 0 && compte.sel.length > 0);
    assert.doesNotMatch(JSON.stringify(compte), new RegExp(MOT_DE_PASSE_VALIDE));

    assert.equal((await app.inject({ method: 'GET', url: '/api/amorcage' })).json().necessaire, false);
    assert.ok((await connexion(app, 'gestion', MOT_DE_PASSE_VALIDE)).startsWith('session='));
  });

  it('POST /api/amorcage refuse un mot de passe de moins de douze caractères', async () => {
    const reponse = await amorcer({ anneeScolaire: ANNEE, identifiant: 'gestion', motDePasse: 'trop-court' });
    assert.equal(reponse.statusCode, 400);
    assert.equal(reponse.json().details.longueurMinimale, 12);
    assert.equal(await db.collection('comptes').countDocuments({}), 0);
    assert.equal(await db.collection('parametres').countDocuments({}), 0);
  });

  it('POST /api/amorcage refuse une année scolaire invalide ou un identifiant non chaîne', async () => {
    const annee = await amorcer({ anneeScolaire: '2026-2028', identifiant: 'gestion', motDePasse: MOT_DE_PASSE_VALIDE });
    assert.equal(annee.statusCode, 400);
    const identifiant = await amorcer({ anneeScolaire: ANNEE, identifiant: { $ne: null }, motDePasse: MOT_DE_PASSE_VALIDE });
    assert.equal(identifiant.statusCode, 400);
    assert.equal(await db.collection('comptes').countDocuments({}), 0);
  });

  it('POST /api/amorcage est refusé une fois un administrateur existant', async () => {
    await creerAdministrateur(db);
    const reponse = await amorcer({ anneeScolaire: ANNEE, identifiant: 'autre', motDePasse: MOT_DE_PASSE_VALIDE });
    assert.equal(reponse.statusCode, 409);
    assert.equal(await db.collection('comptes').countDocuments({}), 1);
  });

  it('avant amorçage, les routes protégées rendent 401 et non 500', async () => {
    for (const route of [{ method: 'GET', url: '/api/moi' }, { method: 'POST', url: '/api/deconnexion' }]) {
      const reponse = await app.inject(route);
      assert.equal(reponse.statusCode, 401, `${route.method} ${route.url}`);
    }
  });
});
