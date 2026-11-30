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
  const enBase = (annee = '2026') => db.collection('dotations').findOne({ professeurId: professeur._id, annee });

  it('PUT /api/dotations/:id crée la dotation si elle n’existe pas, sans exiger de motif', async () => {
    const reponse = await fixer('2026', { elevesTranche1: 25, reportActif: true });
    assert.equal(reponse.statusCode, 200);
    assert.equal(reponse.json().elevesTranche1, 25);
    const stockee = await enBase();
    assert.equal(stockee.elevesTranche1, 25);
    assert.equal(stockee.elevesTranche2, null);
    assert.equal(stockee.reportActif, true);
    assert.deepEqual(stockee.modifications, []);
  });

  it('PUT /api/dotations/:id refuse un montant : seul l’effectif se saisit', async () => {
    const reponse = await fixer('2026', { montantInitial: 25000 });
    assert.equal(reponse.statusCode, 400);
    assert.equal(reponse.json().details.champ, 'montantInitial');
    assert.equal(await db.collection('dotations').countDocuments(), 0);
  });

  it('PUT /api/dotations/:id remplit un effectif vide sans motif', async () => {
    await fixer('2026', { elevesTranche1: 25 });
    const reponse = await fixer('2026', { elevesTranche2: 23 });
    assert.equal(reponse.statusCode, 200);
    assert.equal((await enBase()).elevesTranche2, 23);
  });

  it('PUT /api/dotations/:id modifie un effectif existant et trace le motif', async () => {
    await fixer('2026', { elevesTranche1: 25 });
    const reponse = await fixer('2026', { elevesTranche1: 27, motif: 'Arrivée de deux élèves' });
    assert.equal(reponse.statusCode, 200);
    const stockee = await enBase();
    assert.equal(stockee.elevesTranche1, 27);
    assert.deepEqual(stockee.modifications.map(({ champ, ancienneValeur, nouvelleValeur, motif }) => ({ champ, ancienneValeur, nouvelleValeur, motif })), [
      { champ: 'elevesTranche1', ancienneValeur: 25, nouvelleValeur: 27, motif: 'Arrivée de deux élèves' },
    ]);
  });

  it('PUT /api/dotations/:id exige un motif quand une valeur existante change', async () => {
    await fixer('2026', { elevesTranche1: 25, reportActif: false });
    for (const motif of [undefined, '   ', 42]) {
      const reponse = await fixer('2026', { elevesTranche1: 27, motif });
      assert.equal(reponse.statusCode, 400, `motif=${String(motif)}`);
      assert.equal(reponse.json().details.champ, 'motif');
    }
    assert.equal((await fixer('2026', { reportActif: true })).statusCode, 400);
    assert.equal((await fixer('2026', { elevesTranche1: null })).statusCode, 400);
    const stockee = await enBase();
    assert.equal(stockee.elevesTranche1, 25);
    assert.equal(stockee.reportActif, false);
  });

  it('PUT /api/dotations/:id sans changement réel n’exige pas de motif et ne trace rien', async () => {
    await fixer('2026', { elevesTranche1: 25, reportActif: false });
    const reponse = await fixer('2026', { elevesTranche1: 25, reportActif: false });
    assert.equal(reponse.statusCode, 200);
    assert.equal((await enBase()).modifications.length, 0);
  });

  it('PUT /api/dotations/:id refuse un effectif négatif, décimal ou non entier ; accepte vide', async () => {
    for (const elevesTranche1 of [-1, 25.5, '25', 'abc', Number.MAX_SAFE_INTEGER + 1]) {
      const reponse = await fixer('2026', { elevesTranche1 });
      assert.equal(reponse.statusCode, 400, `elevesTranche1=${String(elevesTranche1)}`);
      assert.equal(reponse.json().details.champ, 'elevesTranche1');
      assert.match(reponse.json().message, /nombre entier d’élèves, positif ou nul/);
    }
    assert.equal(await db.collection('dotations').countDocuments(), 0);
    assert.equal((await fixer('2026', { elevesTranche1: null })).statusCode, 200);
  });

  it('PUT /api/dotations/:id refuse un effectif de tranche 2 pour un professeur désactivé', async () => {
    await db.collection('professeurs').updateOne({ nom: 'Durand' }, { $set: { actif: false } });
    const reponse = await fixer('2026', { elevesTranche2: 20 });
    assert.equal(reponse.statusCode, 400);
    assert.equal(reponse.json().details.champ, 'elevesTranche2');
    assert.equal((await fixer('2026', { elevesTranche1: 20 })).statusCode, 200, 'la tranche 1 reste corrigeable');
  });

  it('PUT /api/dotations/:id exige un report booléen strict', async () => {
    for (const reportActif of ['0', 'true', 1, null]) {
      const reponse = await fixer('2026', { elevesTranche1: 25, reportActif });
      assert.equal(reponse.statusCode, 400, `reportActif=${String(reportActif)}`);
      assert.equal(reponse.json().details.champ, 'reportActif');
    }
    assert.equal(await db.collection('dotations').countDocuments(), 0);
  });

  it('PUT /api/dotations/:id refuse une année absente ou mal formée', async () => {
    for (const annee of ['2026-2027', '1999', 'abc']) {
      const reponse = await fixer(annee, { elevesTranche1: 25 });
      assert.equal(reponse.statusCode, 400, `annee=${annee}`);
      assert.equal(reponse.json().details.champ, 'annee');
    }
    const sans = await appeler('PUT', `/api/dotations/${professeur._id}`, { elevesTranche1: 25 });
    assert.equal(sans.statusCode, 400);
    assert.equal(sans.json().details.champ, 'annee');
  });

  it('PUT /api/dotations/:id rend 404 pour un professeur inconnu', async () => {
    const reponse = await appeler('PUT', '/api/dotations/aaaaaaaaaaaaaaaaaaaaaaaa?annee=2026', { elevesTranche1: 25 });
    assert.equal(reponse.statusCode, 404);
    assert.equal(await db.collection('dotations').countDocuments(), 0);
  });

  it('GET /api/dotations?annee= rend les dotations de l’année avec leurs parts, sans l’historique', async () => {
    await appeler('PUT', '/api/annees/2026', { elevesEcole: 140 });
    await fixer('2026', { elevesTranche1: 25 });
    await fixer('2026', { elevesTranche1: 40, motif: 'Correction' });
    await fixer('2025', { elevesTranche1: 10 });
    const reponse = await appeler('GET', '/api/dotations?annee=2026');
    assert.equal(reponse.statusCode, 200);
    const liste = reponse.json();
    assert.equal(liste.length, 1);
    assert.equal(liste[0].elevesTranche1, 40);
    assert.equal(liste[0].part1, 420000);
    assert.equal(liste[0].part2, 0);
    assert.deepEqual(liste[0].professeur, { nom: 'Durand', prenom: 'Anne', actif: true });
    assert.equal('modifications' in liste[0], false);
    assert.ok(liste[0].derniereModification, 'la date de dernière modification est rendue');
  });

  it('GET /api/dotations sans année utilise l’année courante des paramètres', async () => {
    await fixer('2026', { elevesTranche1: 25 });
    await fixer('2025', { elevesTranche1: 9 });
    await appeler('PUT', '/api/parametres', { anneeCourante: '2025' });
    const liste = (await appeler('GET', '/api/dotations')).json();
    assert.deepEqual(liste.map((d) => d.elevesTranche1), [9]);
  });

  it('GET /api/dotations sans année ni paramètres rend 400', async () => {
    const reponse = await appeler('GET', '/api/dotations');
    assert.equal(reponse.statusCode, 400);
    assert.equal(reponse.json().details.champ, 'annee');
  });

  it('GET /api/dotations refuse une année mal formée', async () => {
    assert.equal((await appeler('GET', '/api/dotations?annee=2026-2027')).statusCode, 400);
  });

  it('GET /api/annees rend les années des dotations et des fiches plus l’année courante, triées', async () => {
    await fixer('2026', { elevesTranche1: 1 });
    await fixer('2024', { elevesTranche1: 1 });
    await appeler('PUT', '/api/annees/2028', { elevesEcole: 10 });
    await appeler('PUT', '/api/parametres', { anneeCourante: '2027' });
    const reponse = await appeler('GET', '/api/annees');
    assert.equal(reponse.statusCode, 200);
    assert.deepEqual(reponse.json(), { annees: ['2024', '2026', '2027', '2028'], anneeCourante: '2027' });
  });

  it('GET /api/annees rend aussi une année qui n’a que des dépenses, sans dotation', async () => {
    await db.collection('depenses').insertOne({
      professeurId: professeur._id, annee: '2023', date: new Date('2023-10-03T00:00:00Z'), libelle: 'Ramette', montant: 1250,
    });
    await appeler('PUT', '/api/parametres', { anneeCourante: '2026' });
    assert.deepEqual((await appeler('GET', '/api/annees')).json().annees, ['2023', '2026']);
  });

  it('GET /api/annees ne duplique pas l’année courante déjà connue', async () => {
    await fixer('2026', { elevesTranche1: 1 });
    await appeler('PUT', '/api/parametres', { anneeCourante: '2026' });
    assert.deepEqual((await appeler('GET', '/api/annees')).json().annees, ['2026']);
  });

  it('GET /api/annees sur base vierge rend une année courante nulle', async () => {
    assert.deepEqual((await appeler('GET', '/api/annees')).json(), { annees: [], anneeCourante: null });
  });

  it('refuse l’accès aux routes de dotations à un professeur', async () => {
    const { identifiant, motDePasse } = await creerProfesseurAvecCompte(db, { nom: 'Autre', prenom: 'Luc' });
    const cookieProf = await connexion(app, identifiant, motDePasse);
    for (const [methode, url] of [['GET', '/api/dotations?annee=2026'], ['GET', '/api/annees'], ['GET', '/api/parametres']]) {
      assert.equal((await appeler(methode, url, undefined, cookieProf)).statusCode, 403, url);
    }
  });
});
