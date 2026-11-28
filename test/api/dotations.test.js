import { describe, it, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { avantChaque, apresTout } from '../aide/base.js';
import { creerApplication, connexion, creerAdministrateur, creerProfesseurAvecCompte } from '../aide/application.js';

describe('routes dotations et années', () => {
  let db;
  let app;
  let cookie;
  let professeur;

  beforeEach(async () => {
    db = await avantChaque();
    app = creerApplication(db);
    const admin = await creerAdministrateur(db);
    cookie = await connexion(app, admin.identifiant, admin.motDePasse);
    ({ professeur } = await creerProfesseurAvecCompte(db));
  });
  afterEach(async () => {
    await app.close();
  });
  after(apresTout);

  const appeler = (method, url, payload, entete = cookie) => app.inject({ method, url, payload, headers: { cookie: entete } });
  const fixer = (annee, corps) => appeler('PUT', `/api/dotations/${professeur._id}?annee=${annee}`, corps);
  const enBase = (annee = '2026-2027') => db.collection('dotations').findOne({ professeurId: professeur._id, anneeScolaire: annee });

  it('PUT /api/dotations/:id crée la dotation si elle n’existe pas, sans exiger de motif', async () => {
    const reponse = await fixer('2026-2027', { montantInitial: 25000, reportActif: true });
    assert.equal(reponse.statusCode, 200);
    assert.equal(reponse.json().montantInitial, 25000);
    const stockee = await enBase();
    assert.equal(stockee.montantInitial, 25000);
    assert.equal(stockee.reportActif, true);
    assert.deepEqual(stockee.modifications, []);
  });

  it('PUT /api/dotations/:id accepte une dotation à zéro', async () => {
    const reponse = await fixer('2026-2027', { montantInitial: 0, reportActif: false });
    assert.equal(reponse.statusCode, 200);
    assert.equal((await enBase()).montantInitial, 0);
  });

  it('PUT /api/dotations/:id modifie le montant et trace le motif', async () => {
    await fixer('2026-2027', { montantInitial: 10000, reportActif: false });
    const reponse = await fixer('2026-2027', { montantInitial: 12000, reportActif: false, motif: 'Ajustement de rentrée' });
    assert.equal(reponse.statusCode, 200);
    const stockee = await enBase();
    assert.equal(stockee.montantInitial, 12000);
    assert.equal(stockee.modifications.length, 1);
    assert.equal(stockee.modifications[0].champ, 'montantInitial');
    assert.equal(stockee.modifications[0].ancienneValeur, 10000);
    assert.equal(stockee.modifications[0].nouvelleValeur, 12000);
    assert.equal(stockee.modifications[0].motif, 'Ajustement de rentrée');
  });

  it('PUT /api/dotations/:id exige un motif quand une valeur change réellement', async () => {
    await fixer('2026-2027', { montantInitial: 10000, reportActif: false });
    for (const motif of [undefined, '   ', 42]) {
      const reponse = await fixer('2026-2027', { montantInitial: 12000, reportActif: false, motif });
      assert.equal(reponse.statusCode, 400, `motif=${String(motif)}`);
      assert.equal(reponse.json().details.champ, 'motif');
    }
    const report = await fixer('2026-2027', { montantInitial: 10000, reportActif: true });
    assert.equal(report.statusCode, 400);
    const stockee = await enBase();
    assert.equal(stockee.montantInitial, 10000);
    assert.equal(stockee.reportActif, false);
  });

  it('PUT /api/dotations/:id sans changement réel n’exige pas de motif et ne trace rien', async () => {
    await fixer('2026-2027', { montantInitial: 10000, reportActif: false });
    const reponse = await fixer('2026-2027', { montantInitial: 10000, reportActif: false });
    assert.equal(reponse.statusCode, 200);
    assert.equal((await enBase()).modifications.length, 0);
  });

  it('PUT /api/dotations/:id refuse un montant négatif, décimal ou non entier', async () => {
    for (const montantInitial of [-1, 10.5, '100', null, undefined, Number.MAX_SAFE_INTEGER + 1]) {
      const reponse = await fixer('2026-2027', { montantInitial, reportActif: false });
      assert.equal(reponse.statusCode, 400, `montantInitial=${String(montantInitial)}`);
      assert.equal(reponse.json().details.champ, 'montantInitial');
    }
    assert.equal(await db.collection('dotations').countDocuments(), 0);
  });

  it('PUT /api/dotations/:id exige un report booléen strict', async () => {
    for (const reportActif of ['0', 'true', 1, null]) {
      const reponse = await fixer('2026-2027', { montantInitial: 10000, reportActif });
      assert.equal(reponse.statusCode, 400, `reportActif=${String(reportActif)}`);
      assert.equal(reponse.json().details.champ, 'reportActif');
    }
    assert.equal(await db.collection('dotations').countDocuments(), 0);
  });

  it('PUT /api/dotations/:id refuse une année absente ou mal formée', async () => {
    for (const annee of ['2026', '2026-2028', 'abc']) {
      const reponse = await fixer(annee, { montantInitial: 10000, reportActif: false });
      assert.equal(reponse.statusCode, 400, `annee=${annee}`);
      assert.equal(reponse.json().details.champ, 'annee');
    }
    const sans = await appeler('PUT', `/api/dotations/${professeur._id}`, { montantInitial: 10000, reportActif: false });
    assert.equal(sans.statusCode, 400);
    assert.equal(sans.json().details.champ, 'annee');
  });

  it('PUT /api/dotations/:id rend 404 pour un professeur inconnu', async () => {
    const reponse = await appeler('PUT', '/api/dotations/aaaaaaaaaaaaaaaaaaaaaaaa?annee=2026-2027', { montantInitial: 10000, reportActif: false });
    assert.equal(reponse.statusCode, 404);
    assert.equal(await db.collection('dotations').countDocuments(), 0);
  });

  it('GET /api/dotations?annee= rend les dotations de l’année avec le professeur, sans l’historique', async () => {
    await fixer('2026-2027', { montantInitial: 10000, reportActif: false });
    await fixer('2026-2027', { montantInitial: 15000, reportActif: false, motif: 'Revalorisation' });
    await fixer('2025-2026', { montantInitial: 9000, reportActif: false });
    const reponse = await appeler('GET', '/api/dotations?annee=2026-2027');
    assert.equal(reponse.statusCode, 200);
    const liste = reponse.json();
    assert.equal(liste.length, 1);
    assert.equal(liste[0].montantInitial, 15000);
    assert.equal(liste[0].professeurId, professeur._id);
    assert.deepEqual(liste[0].professeur, { nom: 'Durand', prenom: 'Anne', actif: true });
    assert.equal('modifications' in liste[0], false);
    assert.ok(liste[0].derniereModification, 'la date de dernière modification est rendue');
  });

  it('GET /api/dotations sans année utilise l’année courante des paramètres', async () => {
    await fixer('2026-2027', { montantInitial: 10000, reportActif: false });
    await fixer('2025-2026', { montantInitial: 9000, reportActif: false });
    await appeler('PUT', '/api/parametres', { anneeScolaireCourante: '2025-2026' });
    const liste = (await appeler('GET', '/api/dotations')).json();
    assert.deepEqual(liste.map((d) => d.montantInitial), [9000]);
  });

  it('GET /api/dotations sans année ni paramètres rend 400', async () => {
    const reponse = await appeler('GET', '/api/dotations');
    assert.equal(reponse.statusCode, 400);
    assert.equal(reponse.json().details.champ, 'annee');
  });

  it('GET /api/dotations refuse une année mal formée', async () => {
    assert.equal((await appeler('GET', '/api/dotations?annee=2026')).statusCode, 400);
  });

  it('GET /api/annees rend les années des dotations plus l’année courante, triées', async () => {
    await fixer('2026-2027', { montantInitial: 1, reportActif: false });
    await fixer('2024-2025', { montantInitial: 1, reportActif: false });
    await appeler('PUT', '/api/parametres', { anneeScolaireCourante: '2027-2028' });
    const reponse = await appeler('GET', '/api/annees');
    assert.equal(reponse.statusCode, 200);
    assert.deepEqual(reponse.json(), { annees: ['2024-2025', '2026-2027', '2027-2028'], anneeCourante: '2027-2028' });
  });

  it('GET /api/annees rend aussi une année qui n’a que des dépenses, sans dotation', async () => {
    await db.collection('depenses').insertOne({
      professeurId: professeur._id, anneeScolaire: '2023-2024', date: new Date('2023-10-03T00:00:00Z'), libelle: 'Ramette', montant: 1250,
    });
    await appeler('PUT', '/api/parametres', { anneeScolaireCourante: '2026-2027' });
    assert.deepEqual((await appeler('GET', '/api/annees')).json().annees, ['2023-2024', '2026-2027']);
  });

  it('GET /api/annees ne duplique pas l’année courante déjà connue', async () => {
    await fixer('2026-2027', { montantInitial: 1, reportActif: false });
    await appeler('PUT', '/api/parametres', { anneeScolaireCourante: '2026-2027' });
    assert.deepEqual((await appeler('GET', '/api/annees')).json().annees, ['2026-2027']);
  });

  it('GET /api/annees sur base vierge rend une année courante nulle', async () => {
    assert.deepEqual((await appeler('GET', '/api/annees')).json(), { annees: [], anneeCourante: null });
  });

  it('refuse l’accès aux routes de dotations à un professeur', async () => {
    const { identifiant, motDePasse } = await creerProfesseurAvecCompte(db, { nom: 'Autre', prenom: 'Luc' });
    const cookieProf = await connexion(app, identifiant, motDePasse);
    for (const [methode, url] of [['GET', '/api/dotations?annee=2026-2027'], ['GET', '/api/annees'], ['GET', '/api/parametres']]) {
      assert.equal((await appeler(methode, url, undefined, cookieProf)).statusCode, 403, url);
    }
  });
});
