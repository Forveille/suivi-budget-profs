import { describe, it, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { avantChaque, apresTout } from '../aide/base.js';
import { creerApplication, connexion, creerAdministrateur } from '../aide/application.js';
import { creerDepotProfesseurs } from '../../src/depots/professeurs.js';
import { creerDepotDotations } from '../../src/depots/dotations.js';
import { creerDepotDepenses } from '../../src/depots/depenses.js';
import { creerDepotParametres } from '../../src/depots/parametres.js';

describe('route de clôture d’année', () => {
  let db;
  let app;
  let cookie;
  let professeurs;
  let dotations;
  let depenses;
  let parametres;

  beforeEach(async () => {
    db = await avantChaque();
    app = creerApplication(db);
    const admin = await creerAdministrateur(db);
    cookie = await connexion(app, admin.identifiant, admin.motDePasse);
    professeurs = creerDepotProfesseurs(db);
    dotations = creerDepotDotations(db);
    depenses = creerDepotDepenses(db);
    parametres = creerDepotParametres(db);
  });
  afterEach(async () => {
    await app.close();
  });
  after(apresTout);

  const preparer = (requete = '?annee=2026') => app.inject({ method: 'GET', url: `/api/annees/cloture${requete}`, headers: { cookie } });
  const cloturer = (payload) => app.inject({ method: 'POST', url: '/api/annees/cloture', headers: { cookie }, payload });
  const lireSynthese = async (annee) => (await app.inject({ method: 'GET', url: `/api/synthese?annee=${annee}`, headers: { cookie } })).json();
  const creerProfesseur = async (nom, prenom = 'Anne', actif = true) => {
    const professeur = await professeurs.creer({ nom, prenom });
    return actif ? professeur : professeurs.modifier(professeur._id, { actif: false });
  };
  /** Fiche 2026 où chaque élève de tranche 1 vaut 10,00 € : 100 élèves, 10 € par élève, ni administratif ni tranche 2. */
  const ficherSimple = () => db.collection('annees').insertOne({
    _id: '2026', elevesEcole: 100, montantAlloueForce: null, tauxParEleve: 1000, tauxAdministratif: 0, partTranche1: 100, modifications: [],
  });
  const doter = (professeur, annee, elevesTranche1, reportActif = false) =>
    dotations.enregistrer({ professeurId: professeur._id, annee, elevesTranche1, elevesTranche2: null, reportActif });
  const ECOLE = { elevesEcole: 140, montantAlloueForce: null };
  const depenser = (professeur, annee, montant) =>
    depenses.creer({ professeurId: professeur._id, annee, date: '2026-10-02', libelle: 'Achat', montant, document: null });

  it('GET /api/annees/cloture propose chaque professeur actif avec son restant', async () => {
    const durand = await creerProfesseur('Durand');
    const martin = await creerProfesseur('Martin', 'Paul');
    const ancien = await creerProfesseur('Ancien', 'Zoé', false);
    await ficherSimple();
    await doter(durand, '2026', 50);
    await doter(martin, '2026', 30);
    await doter(ancien, '2026', 20);
    await depenser(durand, '2026', 12500);

    const reponse = await preparer();
    assert.equal(reponse.statusCode, 200);
    const corps = reponse.json();
    assert.equal(corps.anneeSource, '2026');
    assert.equal(corps.anneeCible, '2027');
    assert.equal(corps.elevesEcolePropose, 100);
    assert.deepEqual(
      corps.lignes.map(({ nom, restant, elevesTranche1Propose }) => ({ nom, restant, elevesTranche1Propose })),
      [
        { nom: 'Durand', restant: 37500, elevesTranche1Propose: 50 },
        { nom: 'Martin', restant: 30000, elevesTranche1Propose: 30 },
      ],
    );
    assert.equal(corps.lignes[0].professeurId, durand._id);
  });

  it('GET /api/annees/cloture sans paramètre part de l’année courante', async () => {
    const durand = await creerProfesseur('Durand');
    await doter(durand, '2026', 50);
    await parametres.ecrire({ anneeCourante: '2026' });
    const reponse = await preparer('');
    assert.equal(reponse.statusCode, 200);
    assert.equal(reponse.json().anneeSource, '2026');
  });

  it('GET /api/annees/cloture sans paramètre ni année courante rend 400', async () => {
    const reponse = await preparer('');
    assert.equal(reponse.statusCode, 400);
    assert.match(reponse.json().message, /année/i);
    assert.deepEqual(Object.keys(reponse.json()).sort(), ['details', 'message']);
  });

  it('GET /api/annees/cloture refuse une année mal formée', async () => {
    assert.equal((await preparer('?annee=2026-2027')).statusCode, 400);
  });

  it('GET /api/annees reste servi à côté de /api/annees/cloture', async () => {
    const reponse = await app.inject({ method: 'GET', url: '/api/annees', headers: { cookie } });
    assert.equal(reponse.statusCode, 200);
    assert.ok(Array.isArray(reponse.json().annees));
  });

  it('POST /api/annees/cloture crée la fiche et les dotations, puis bascule l’année courante', async () => {
    const durand = await creerProfesseur('Durand');
    const martin = await creerProfesseur('Martin', 'Paul');
    const absent = await creerProfesseur('Absent', 'Léa');
    await doter(durand, '2026', 50);
    await doter(martin, '2026', 30);
    await doter(absent, '2026', 20);
    await parametres.ecrire({ anneeCourante: '2026' });

    const reponse = await cloturer({
      anneeSource: '2026',
      anneeCible: '2027',
      ...ECOLE,
      choix: [
        { professeurId: durand._id, elevesTranche1: 100, reportActif: true },
        { professeurId: martin._id, elevesTranche1: 40, reportActif: false },
      ],
    });
    assert.equal(reponse.statusCode, 200);
    assert.deepEqual(reponse.json(), { anneeCourante: '2027', dotationsCreees: 2 });
    assert.equal((await parametres.lire()).anneeCourante, '2027');
    const fiche = await db.collection('annees').findOne({ _id: '2027' });
    assert.deepEqual([fiche.elevesEcole, fiche.montantAlloueForce, fiche.tauxParEleve, fiche.tauxAdministratif, fiche.partTranche1], [140, null, 5250, 1250, 75]);

    const creees = await dotations.listerParAnnee('2027');
    assert.deepEqual(
      creees.map(({ professeurId, elevesTranche1, elevesTranche2, reportActif }) => ({ professeurId, elevesTranche1, elevesTranche2, reportActif })).sort((a, b) => b.elevesTranche1 - a.elevesTranche1),
      [
        { professeurId: durand._id, elevesTranche1: 100, elevesTranche2: null, reportActif: true },
        { professeurId: martin._id, elevesTranche1: 40, elevesTranche2: null, reportActif: false },
      ],
    );
    const vue = (await app.inject({ method: 'GET', url: '/api/annees/2027', headers: { cookie } })).json();
    assert.deepEqual(vue.lignes.filter((l) => l.aUneDotation).map((l) => l.part1), [300000, 120000]);
    assert.equal((await dotations.listerParAnnee('2026')).length, 3, 'l’année source n’est pas touchée');
  });

  it('POST /api/annees/cloture fonctionne même sans fiche pour l’année source', async () => {
    const durand = await creerProfesseur('Durand');
    const reponse = await cloturer({ anneeSource: '2026', anneeCible: '2027', ...ECOLE, choix: [{ professeurId: durand._id, elevesTranche1: 140, reportActif: true }] });
    assert.equal(reponse.statusCode, 200);
  });

  it('POST /api/annees/cloture refuse un montant alloué sous l’administratif, sans rien écrire', async () => {
    const durand = await creerProfesseur('Durand');
    const reponse = await cloturer({ anneeSource: '2026', anneeCible: '2027', elevesEcole: 140, montantAlloueForce: 1000, choix: [{ professeurId: durand._id, elevesTranche1: 140, reportActif: false }] });
    assert.equal(reponse.statusCode, 400);
    assert.equal(await db.collection('annees').countDocuments(), 0);
    assert.equal(await db.collection('dotations').countDocuments(), 0);
  });

  it('POST /api/annees/cloture ne crée rien pour un professeur absent de choix', async () => {
    const durand = await creerProfesseur('Durand');
    const absent = await creerProfesseur('Absent', 'Léa');
    await doter(durand, '2026', 50);
    await doter(absent, '2026', 20);
    await cloturer({
      anneeSource: '2026',
      anneeCible: '2027',
      ...ECOLE,
      choix: [{ professeurId: durand._id, elevesTranche1: 10, reportActif: false }],
    });
    const creees = await dotations.listerParAnnee('2027');
    assert.deepEqual(creees.map((d) => d.professeurId), [durand._id]);
  });

  it('POST /api/annees/cloture stocke reportActif, pas un montant figé', async () => {
    const durand = await creerProfesseur('Durand');
    await ficherSimple();
    await doter(durand, '2026', 50);
    const depense = await depenser(durand, '2026', 10000);

    // 2027 reprend les taux de 2026 (10 € par élève, ni administratif ni tranche 2) : 10 élèves = 100 € de tranche 1.
    const reponse = await cloturer({
      anneeSource: '2026',
      anneeCible: '2027',
      elevesEcole: 10,
      montantAlloueForce: null,
      choix: [{ professeurId: durand._id, elevesTranche1: 10, reportActif: true }],
    });
    assert.equal(reponse.statusCode, 200);
    const [stockee] = await dotations.listerParAnnee('2027');
    assert.equal(stockee.reportActif, true);
    assert.equal('report' in stockee, false, 'aucun montant de report n’est stocké');

    let ligne = (await lireSynthese('2027')).lignes[0];
    // Seul professeur doté en 2026, Durand y reçoit toute la tranche 1 (1 000 €) : restant 900 €.
    assert.equal(ligne.report, 90000);
    assert.equal(ligne.dotation, 100000);

    // Correction d’une dépense de l’année source : la dotation de l’année cible suit.
    await depenses.modifier(depense._id, { montant: 25000 });
    ligne = (await lireSynthese('2027')).lignes[0];
    assert.equal(ligne.report, 75000);
    assert.equal(ligne.dotation, 85000);
    assert.equal(ligne.restant, 85000);
  });

  it('POST /api/annees/cloture rejouée sur la même année rend 409', async () => {
    const durand = await creerProfesseur('Durand');
    await doter(durand, '2026', 50);
    const corps = {
      anneeSource: '2026',
      anneeCible: '2027',
      ...ECOLE,
      choix: [{ professeurId: durand._id, elevesTranche1: 10, reportActif: false }],
    };
    assert.equal((await cloturer(corps)).statusCode, 200);
    const rejeu = await cloturer({ ...corps, choix: [{ ...corps.choix[0], elevesTranche1: 99 }] });
    assert.equal(rejeu.statusCode, 409);
    assert.deepEqual(Object.keys(rejeu.json()).sort(), ['details', 'message']);
    const creees = await dotations.listerParAnnee('2027');
    assert.equal(creees.length, 1);
    assert.equal(creees[0].elevesTranche1, 10, 'le rejeu n’a rien modifié');
  });

  it('POST /api/annees/cloture refuse une année cible qui n’est pas la suivante', async () => {
    const durand = await creerProfesseur('Durand');
    await parametres.ecrire({ anneeCourante: '2026' });
    const choix = [{ professeurId: durand._id, elevesTranche1: 10, reportActif: false }];
    for (const anneeCible of ['2028', '2026', '2025', undefined, 'n’importe quoi']) {
      const reponse = await cloturer({ anneeSource: '2026', anneeCible, ...ECOLE, choix });
      assert.equal(reponse.statusCode, 400, String(anneeCible));
    }
    assert.equal((await cloturer({ anneeSource: 'abc', anneeCible: '2027', ...ECOLE, choix })).statusCode, 400);
    assert.equal((await dotations.anneesConnues()).length, 0);
    assert.equal((await parametres.lire()).anneeCourante, '2026', 'l’année courante ne bouge pas');
  });

  it('POST /api/annees/cloture refuse un professeur inconnu et ne crée aucune dotation', async () => {
    const durand = await creerProfesseur('Durand');
    const inconnu = '0123456789abcdef01234567';
    const reponse = await cloturer({
      anneeSource: '2026',
      anneeCible: '2027',
      ...ECOLE,
      choix: [
        { professeurId: durand._id, elevesTranche1: 10, reportActif: false },
        { professeurId: inconnu, elevesTranche1: 10, reportActif: false },
      ],
    });
    assert.equal(reponse.statusCode, 400);
    assert.deepEqual(reponse.json().details.professeurIds, [inconnu]);
    assert.equal(await db.collection('dotations').countDocuments(), 0, 'aucune dotation orpheline ni partielle');
    assert.equal(await db.collection('annees').countDocuments(), 0, 'aucune fiche créée');
    assert.equal(await parametres.lire(), null, 'l’année courante ne bouge pas');
  });

  it('POST /api/annees/cloture accepte un professeur désactivé entre la préparation et l’envoi', async () => {
    const ancien = await creerProfesseur('Ancien', 'Zoé', false);
    const reponse = await cloturer({
      anneeSource: '2026',
      anneeCible: '2027',
      ...ECOLE,
      choix: [{ professeurId: ancien._id, elevesTranche1: 10, reportActif: false }],
    });
    assert.equal(reponse.statusCode, 200);
  });

  it('POST /api/annees/cloture refuse un élément de choix qui n’est pas un objet, sans rien écrire', async () => {
    const durand = await creerProfesseur('Durand');
    const valide = { professeurId: durand._id, elevesTranche1: 10, reportActif: false };
    for (const choix of [[null], ['texte'], [42], [valide, null], [[]]]) {
      const reponse = await cloturer({ anneeSource: '2026', anneeCible: '2027', ...ECOLE, choix });
      assert.equal(reponse.statusCode, 400, JSON.stringify(choix));
      assert.deepEqual(Object.keys(reponse.json()).sort(), ['details', 'message']);
    }
    assert.equal(await db.collection('dotations').countDocuments(), 0);
    assert.equal(await parametres.lire(), null);
  });

  it('POST /api/annees/cloture refuse un choix absent ou invalide, sans rien écrire', async () => {
    const durand = await creerProfesseur('Durand');
    const base = { anneeSource: '2026', anneeCible: '2027', ...ECOLE };
    const invalides = [
      undefined,
      'non',
      [{ professeurId: durand._id, elevesTranche1: 12.5, reportActif: false }],
      [{ professeurId: durand._id, elevesTranche1: -1, reportActif: false }],
      [{ professeurId: durand._id, elevesTranche1: 10, reportActif: 'oui' }],
      [{ professeurId: durand._id, elevesTranche1: 10, reportActif: true }, { professeurId: durand._id, elevesTranche1: 10, reportActif: true }],
    ];
    for (const choix of invalides) {
      assert.equal((await cloturer({ ...base, choix })).statusCode, 400, JSON.stringify(choix));
    }
    for (const elevesEcole of [undefined, -1, 2.5, '140']) {
      assert.equal((await cloturer({ ...base, elevesEcole, choix: [] })).statusCode, 400, String(elevesEcole));
    }
    assert.equal((await dotations.anneesConnues()).length, 0);
    assert.equal(await parametres.lire(), null);
  });
});
