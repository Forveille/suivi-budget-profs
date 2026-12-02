import { describe, it, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { avantChaque, apresTout } from '../aide/base.js';
import { creerApplication, connexion, creerAdministrateur, creerProfesseurAvecCompte } from '../aide/application.js';
import { creerDepotProfesseurs } from '../../src/depots/professeurs.js';

/** L'exemple de référence de la conception : cinq professeurs, 140 élèves, puis 144 en septembre. */
const REFERENCE = [
  { nom: 'A', prenom: 'Prof', t1: 25, t2: 23 },
  { nom: 'B', prenom: 'Prof', t1: 25, t2: 27 },
  { nom: 'C', prenom: 'Prof', t1: 25, t2: 29 },
  { nom: 'D', prenom: 'Prof', t1: 25, t2: 25 },
  { nom: 'E', prenom: 'Prof', t1: 40, t2: 40 },
];

describe('routes de la fiche d’année', () => {
  let db;
  let app;
  let cookie;
  let profs;

  beforeEach(async () => {
    db = await avantChaque();
    app = creerApplication(db);
    const admin = await creerAdministrateur(db);
    cookie = await connexion(app, admin.identifiant, admin.motDePasse);
    const depot = creerDepotProfesseurs(db);
    profs = [];
    for (const { nom, prenom, t1, t2 } of REFERENCE) profs.push({ ...(await depot.creer({ nom, prenom })), t1, t2 });
  });
  afterEach(async () => {
    await app.close();
  });
  after(apresTout);

  const appeler = (method, url, payload, entete = cookie) => app.inject({ method, url, payload, headers: { cookie: entete } });
  const fiche = () => appeler('GET', '/api/annees/2027');
  const remplirTranche1 = async () => {
    await appeler('PUT', '/api/annees/2027', { elevesEcole: 140 });
    for (const p of profs) await appeler('PUT', `/api/dotations/${p._id}?annee=2027`, { elevesTranche1: p.t1 });
  };
  const tranche2 = (effectifs, extra = {}) => appeler('PUT', '/api/annees/2027/tranche2', { effectifs, ...extra });

  it('l’exemple de référence se retrouve au centime près, de bout en bout', async () => {
    await remplirTranche1();
    const reponse = await tranche2(profs.map((p) => ({ professeurId: p._id, elevesTranche2: p.t2 })));
    assert.equal(reponse.statusCode, 200);
    const corps = (await fiche()).json();
    assert.equal(corps.montantAlloue, 735000);
    assert.equal(corps.administratif, 175000);
    assert.equal(corps.extraScolaire, 595000, 'budget extra-scolaire, à part du montant alloué');
    assert.equal(corps.enveloppe1, 420000);
    assert.equal(corps.enveloppe2, 140000);
    assert.equal(corps.complete, true);
    assert.equal(corps.tranche2Repartie, true);
    assert.deepEqual(corps.lignes.map((l) => l.part1), [75000, 75000, 75000, 75000, 120000]);
    assert.deepEqual(corps.lignes.map((l) => l.part2), [22361, 26250, 28194, 24306, 38889]);
    assert.deepEqual(corps.lignes.map((l) => l.dotation), [97361, 101250, 103194, 99306, 158889]);
  });

  it('GET /api/annees/:annee sans fiche rend une année incomplète', async () => {
    const corps = (await fiche()).json();
    assert.equal(corps.elevesEcole, null);
    assert.equal(corps.complete, false);
    assert.equal(corps.montantAlloue, null);
  });

  it('PUT /api/annees/:annee refuse un montant forcé sous l’administratif, sans rien écrire', async () => {
    await appeler('PUT', '/api/annees/2027', { elevesEcole: 140 });
    const reponse = await appeler('PUT', '/api/annees/2027', { montantAlloueForce: 100000, motif: 'essai' });
    assert.equal(reponse.statusCode, 400);
    assert.match(reponse.json().message, /ne couvre pas la part de l’école/);
    assert.equal((await db.collection('annees').findOne({ _id: '2027' })).montantAlloueForce, null);
  });

  it('PUT /api/annees/:annee force le montant sans motif à la première saisie, puis revient au calcul avec un motif', async () => {
    await appeler('PUT', '/api/annees/2027', { elevesEcole: 140 });
    const force = await appeler('PUT', '/api/annees/2027', { montantAlloueForce: 750000 });
    assert.equal(force.statusCode, 200);
    assert.equal(force.json().montantAlloue, 750000);
    assert.equal(force.json().montantCalcule, 735000);
    const sansMotif = await appeler('PUT', '/api/annees/2027', { montantAlloueForce: null });
    assert.equal(sansMotif.statusCode, 400);
    assert.equal(sansMotif.json().details.champ, 'motif');
    const retour = await appeler('PUT', '/api/annees/2027', { montantAlloueForce: null, motif: 'Retour au calcul' });
    assert.equal(retour.statusCode, 200);
    assert.equal(retour.json().montantAlloue, 735000);
    const journal = (await db.collection('annees').findOne({ _id: '2027' })).modifications;
    assert.deepEqual(journal.map((m) => [m.champ, m.ancienneValeur, m.nouvelleValeur, m.motif]), [
      ['montantAlloueForce', null, 750000, null],
      ['montantAlloueForce', 750000, null, 'Retour au calcul'],
    ]);
  });

  it('PUT /api/annees/:annee crée la fiche avec les taux de l’année précédente, sinon les taux par défaut', async () => {
    await db.collection('annees').insertOne({ _id: '2026', elevesEcole: 100, montantAlloueForce: null, tauxParEleve: 6000, tauxAdministratif: 1000, partTranche1: 80, modifications: [] });
    await appeler('PUT', '/api/annees/2027', { elevesEcole: 10 });
    await appeler('PUT', '/api/annees/2030', { elevesEcole: 10 });
    const f2027 = await db.collection('annees').findOne({ _id: '2027' });
    const f2030 = await db.collection('annees').findOne({ _id: '2030' });
    assert.deepEqual([f2027.tauxParEleve, f2027.tauxAdministratif, f2027.partTranche1], [6000, 1000, 80]);
    assert.deepEqual([f2030.tauxParEleve, f2030.tauxAdministratif, f2030.partTranche1], [5250, 1250, 75]);
    assert.deepEqual([f2027.tauxExtraScolaire, f2030.tauxExtraScolaire], [4250, 4250]);
  });

  it('PUT /api/annees/:annee refuse des élèves de l’école invalides', async () => {
    for (const elevesEcole of [-1, 2.5, '140', 'abc']) {
      const reponse = await appeler('PUT', '/api/annees/2027', { elevesEcole });
      assert.equal(reponse.statusCode, 400, String(elevesEcole));
      assert.equal(reponse.json().details.champ, 'elevesEcole');
    }
  });

  it('PUT /api/annees/:annee/tranche2 refuse tout en bloc si un professeur est désactivé', async () => {
    await remplirTranche1();
    await db.collection('professeurs').updateOne({ nom: 'E' }, { $set: { actif: false } });
    const reponse = await tranche2(profs.map((p) => ({ professeurId: p._id, elevesTranche2: p.t2 })));
    assert.equal(reponse.statusCode, 400);
    assert.equal(await db.collection('dotations').countDocuments({ elevesTranche2: { $ne: null } }), 0);
  });

  it('PUT /api/annees/:annee/tranche2 crée la dotation d’un nouvel arrivant et exige un motif pour changer un effectif saisi', async () => {
    await remplirTranche1();
    const nouveau = await creerDepotProfesseurs(db).creer({ nom: 'F', prenom: 'Prof' });
    const effectifs = [...profs.map((p) => ({ professeurId: p._id, elevesTranche2: p.t2 })), { professeurId: nouveau._id, elevesTranche2: 10 }];
    assert.equal((await tranche2(effectifs)).statusCode, 200);
    const sienne = await db.collection('dotations').findOne({ professeurId: nouveau._id, annee: '2027' });
    assert.deepEqual([sienne.elevesTranche1, sienne.elevesTranche2, 'reportActif' in sienne], [null, 10, false]);
    effectifs[0].elevesTranche2 = 24;
    assert.equal((await tranche2(effectifs)).statusCode, 400);
    assert.equal((await tranche2(effectifs, { motif: 'Correction' })).statusCode, 200);
  });

  it('PUT /api/annees/:annee/tranche2 refuse un effectif mal formé', async () => {
    await remplirTranche1();
    for (const elevesTranche2 of [25.5, -1, '25', 'abc']) {
      const reponse = await tranche2([{ professeurId: profs[0]._id, elevesTranche2 }]);
      assert.equal(reponse.statusCode, 400, String(elevesTranche2));
    }
  });

  it('POST /api/annees/apercu calcule sans rien écrire', async () => {
    const reponse = await appeler('POST', '/api/annees/apercu', {
      annee: '2027',
      elevesEcole: 140,
      montantAlloueForce: null,
      effectifs: profs.map((p) => ({ professeurId: p._id, elevesTranche1: p.t1, elevesTranche2: p.t2 })),
    });
    assert.equal(reponse.statusCode, 200);
    assert.deepEqual(reponse.json().lignes.map((l) => l.part2), [22361, 26250, 28194, 24306, 38889]);
    assert.equal(reponse.json().extraScolaire, 595000);
    assert.equal(await db.collection('annees').countDocuments(), 0);
    assert.equal(await db.collection('dotations').countDocuments(), 0);
  });

  it('POST /api/annees/apercu ajoute à la tranche 2 le reste reversé par un professeur parti', async () => {
    await remplirTranche1();
    const parti = profs[4];
    await db.collection('professeurs').updateOne({ _id: parti._id }, { $set: { actif: false } });
    await db.collection('dotations').updateOne({ professeurId: parti._id, annee: '2027' }, { $set: { parti: true } });
    await db.collection('depenses').insertOne({ professeurId: parti._id, annee: '2027', date: '2027-03-01', libelle: 'Achat', montant: 70000, document: null });
    const restants = profs.slice(0, 4);
    const reponse = await appeler('POST', '/api/annees/apercu', {
      annee: '2027',
      elevesEcole: 140,
      montantAlloueForce: null,
      effectifs: restants.map((p) => ({ professeurId: p._id, elevesTranche1: p.t1, elevesTranche2: p.t2 })),
    });
    assert.equal(reponse.statusCode, 200);
    const corps = reponse.json();
    assert.equal(corps.enveloppe2, 140000);
    assert.equal(corps.enveloppe2Totale, 190000);
    assert.deepEqual(corps.reversements, [{ professeurId: parti._id, nom: parti.nom, prenom: parti.prenom, montant: 50000 }]);
    const parts = corps.lignes.filter((l) => l.professeurId !== parti._id).map((l) => l.part2);
    assert.equal(parts.reduce((x, y) => x + y, 0), 190000);
  });

  it('POST /api/annees/apercu refuse un montant forcé sous l’administratif', async () => {
    const reponse = await appeler('POST', '/api/annees/apercu', { annee: '2027', elevesEcole: 140, montantAlloueForce: 1, effectifs: [] });
    assert.equal(reponse.statusCode, 400);
  });

  it('les routes de la fiche d’année sont refusées à un professeur', async () => {
    const { identifiant, motDePasse } = await creerProfesseurAvecCompte(db, { nom: 'Autre', prenom: 'Luc' });
    const cookieProf = await connexion(app, identifiant, motDePasse);
    for (const [methode, url] of [['GET', '/api/annees/2027'], ['PUT', '/api/annees/2027'], ['POST', '/api/annees/apercu'], ['PUT', '/api/annees/2027/tranche2']]) {
      assert.equal((await appeler(methode, url, {}, cookieProf)).statusCode, 403, `${methode} ${url}`);
    }
  });
});
