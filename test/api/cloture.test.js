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

  const preparer = (requete = '?annee=2026-2027') => app.inject({ method: 'GET', url: `/api/annees/cloture${requete}`, headers: { cookie } });
  const cloturer = (payload) => app.inject({ method: 'POST', url: '/api/annees/cloture', headers: { cookie }, payload });
  const lireSynthese = async (annee) => (await app.inject({ method: 'GET', url: `/api/synthese?annee=${annee}`, headers: { cookie } })).json();
  const creerProfesseur = async (nom, prenom = 'Anne', actif = true) => {
    const professeur = await professeurs.creer({ nom, prenom });
    return actif ? professeur : professeurs.modifier(professeur._id, { actif: false });
  };
  const doter = (professeur, anneeScolaire, montantInitial, reportActif = false) =>
    dotations.enregistrer({ professeurId: professeur._id, anneeScolaire, montantInitial, reportActif });
  const depenser = (professeur, anneeScolaire, montant) =>
    depenses.creer({ professeurId: professeur._id, anneeScolaire, date: '2026-10-02', libelle: 'Achat', montant, document: null });

  it('GET /api/annees/cloture propose chaque professeur actif avec son restant', async () => {
    const durand = await creerProfesseur('Durand');
    const martin = await creerProfesseur('Martin', 'Paul');
    const ancien = await creerProfesseur('Ancien', 'Zoé', false);
    await doter(durand, '2026-2027', 50000);
    await doter(martin, '2026-2027', 30000);
    await doter(ancien, '2026-2027', 10000);
    await depenser(durand, '2026-2027', 12500);

    const reponse = await preparer();
    assert.equal(reponse.statusCode, 200);
    const corps = reponse.json();
    assert.equal(corps.anneeSource, '2026-2027');
    assert.equal(corps.anneeCible, '2027-2028');
    assert.deepEqual(
      corps.lignes.map(({ nom, restant, montantPropose }) => ({ nom, restant, montantPropose })),
      [
        { nom: 'Durand', restant: 37500, montantPropose: 50000 },
        { nom: 'Martin', restant: 30000, montantPropose: 30000 },
      ],
    );
    assert.equal(corps.lignes[0].professeurId, durand._id);
  });

  it('GET /api/annees/cloture sans paramètre part de l’année courante', async () => {
    const durand = await creerProfesseur('Durand');
    await doter(durand, '2026-2027', 50000);
    await parametres.ecrire({ anneeScolaireCourante: '2026-2027' });
    const reponse = await preparer('');
    assert.equal(reponse.statusCode, 200);
    assert.equal(reponse.json().anneeSource, '2026-2027');
  });

  it('GET /api/annees/cloture sans paramètre ni année courante rend 400', async () => {
    const reponse = await preparer('');
    assert.equal(reponse.statusCode, 400);
    assert.match(reponse.json().message, /année/i);
    assert.deepEqual(Object.keys(reponse.json()).sort(), ['details', 'message']);
  });

  it('GET /api/annees/cloture refuse une année mal formée', async () => {
    assert.equal((await preparer('?annee=2026')).statusCode, 400);
  });

  it('GET /api/annees reste servi à côté de /api/annees/cloture', async () => {
    const reponse = await app.inject({ method: 'GET', url: '/api/annees', headers: { cookie } });
    assert.equal(reponse.statusCode, 200);
    assert.ok(Array.isArray(reponse.json().annees));
  });

  it('POST /api/annees/cloture crée les dotations et bascule l’année courante', async () => {
    const durand = await creerProfesseur('Durand');
    const martin = await creerProfesseur('Martin', 'Paul');
    const absent = await creerProfesseur('Absent', 'Léa');
    await doter(durand, '2026-2027', 50000);
    await doter(martin, '2026-2027', 30000);
    await doter(absent, '2026-2027', 20000);
    await parametres.ecrire({ anneeScolaireCourante: '2026-2027' });

    const reponse = await cloturer({
      anneeSource: '2026-2027',
      anneeCible: '2027-2028',
      choix: [
        { professeurId: durand._id, montantInitial: 55000, reportActif: true },
        { professeurId: martin._id, montantInitial: 0, reportActif: false },
      ],
    });
    assert.equal(reponse.statusCode, 200);
    assert.deepEqual(reponse.json(), { anneeScolaireCourante: '2027-2028', dotationsCreees: 2 });
    assert.equal((await parametres.lire()).anneeScolaireCourante, '2027-2028');

    const creees = await dotations.listerParAnnee('2027-2028');
    assert.deepEqual(
      creees.map(({ professeurId, montantInitial, reportActif }) => ({ professeurId, montantInitial, reportActif })).sort((a, b) => b.montantInitial - a.montantInitial),
      [
        { professeurId: durand._id, montantInitial: 55000, reportActif: true },
        { professeurId: martin._id, montantInitial: 0, reportActif: false },
      ],
    );
    assert.equal((await dotations.listerParAnnee('2026-2027')).length, 3, 'l’année source n’est pas touchée');
  });

  it('POST /api/annees/cloture ne crée rien pour un professeur absent de choix', async () => {
    const durand = await creerProfesseur('Durand');
    const absent = await creerProfesseur('Absent', 'Léa');
    await doter(durand, '2026-2027', 50000);
    await doter(absent, '2026-2027', 20000);
    await cloturer({
      anneeSource: '2026-2027',
      anneeCible: '2027-2028',
      choix: [{ professeurId: durand._id, montantInitial: 100, reportActif: false }],
    });
    const creees = await dotations.listerParAnnee('2027-2028');
    assert.deepEqual(creees.map((d) => d.professeurId), [durand._id]);
  });

  it('POST /api/annees/cloture stocke reportActif, pas un montant figé', async () => {
    const durand = await creerProfesseur('Durand');
    await doter(durand, '2026-2027', 50000);
    const depense = await depenser(durand, '2026-2027', 10000);

    const reponse = await cloturer({
      anneeSource: '2026-2027',
      anneeCible: '2027-2028',
      choix: [{ professeurId: durand._id, montantInitial: 60000, reportActif: true }],
    });
    assert.equal(reponse.statusCode, 200);
    const [stockee] = await dotations.listerParAnnee('2027-2028');
    assert.equal(stockee.reportActif, true);
    assert.equal('report' in stockee, false, 'aucun montant de report n’est stocké');

    let ligne = (await lireSynthese('2027-2028')).lignes[0];
    assert.equal(ligne.report, 40000);
    assert.equal(ligne.dotation, 100000);

    // Correction d’une dépense de l’année source : la dotation de l’année cible suit.
    await depenses.modifier(depense._id, { montant: 25000 });
    ligne = (await lireSynthese('2027-2028')).lignes[0];
    assert.equal(ligne.report, 25000);
    assert.equal(ligne.dotation, 85000);
    assert.equal(ligne.restant, 85000);
  });

  it('POST /api/annees/cloture rejouée sur la même année rend 409', async () => {
    const durand = await creerProfesseur('Durand');
    await doter(durand, '2026-2027', 50000);
    const corps = {
      anneeSource: '2026-2027',
      anneeCible: '2027-2028',
      choix: [{ professeurId: durand._id, montantInitial: 100, reportActif: false }],
    };
    assert.equal((await cloturer(corps)).statusCode, 200);
    const rejeu = await cloturer({ ...corps, choix: [{ ...corps.choix[0], montantInitial: 999 }] });
    assert.equal(rejeu.statusCode, 409);
    assert.deepEqual(Object.keys(rejeu.json()).sort(), ['details', 'message']);
    const creees = await dotations.listerParAnnee('2027-2028');
    assert.equal(creees.length, 1);
    assert.equal(creees[0].montantInitial, 100, 'le rejeu n’a rien modifié');
  });

  it('POST /api/annees/cloture refuse une année cible qui n’est pas la suivante', async () => {
    const durand = await creerProfesseur('Durand');
    await parametres.ecrire({ anneeScolaireCourante: '2026-2027' });
    const choix = [{ professeurId: durand._id, montantInitial: 100, reportActif: false }];
    for (const anneeCible of ['2028-2029', '2026-2027', '2025-2026', undefined, 'n’importe quoi']) {
      const reponse = await cloturer({ anneeSource: '2026-2027', anneeCible, choix });
      assert.equal(reponse.statusCode, 400, String(anneeCible));
    }
    assert.equal((await cloturer({ anneeSource: 'abc', anneeCible: '2027-2028', choix })).statusCode, 400);
    assert.equal((await dotations.anneesConnues()).length, 0);
    assert.equal((await parametres.lire()).anneeScolaireCourante, '2026-2027', 'l’année courante ne bouge pas');
  });

  it('POST /api/annees/cloture refuse un professeur inconnu et ne crée aucune dotation', async () => {
    const durand = await creerProfesseur('Durand');
    const inconnu = '0123456789abcdef01234567';
    const reponse = await cloturer({
      anneeSource: '2026-2027',
      anneeCible: '2027-2028',
      choix: [
        { professeurId: durand._id, montantInitial: 100, reportActif: false },
        { professeurId: inconnu, montantInitial: 100, reportActif: false },
      ],
    });
    assert.equal(reponse.statusCode, 400);
    assert.deepEqual(reponse.json().details.professeurIds, [inconnu]);
    assert.equal(await db.collection('dotations').countDocuments(), 0, 'aucune dotation orpheline ni partielle');
    assert.equal(await parametres.lire(), null, 'l’année courante ne bouge pas');
  });

  it('POST /api/annees/cloture accepte un professeur désactivé entre la préparation et l’envoi', async () => {
    const ancien = await creerProfesseur('Ancien', 'Zoé', false);
    const reponse = await cloturer({
      anneeSource: '2026-2027',
      anneeCible: '2027-2028',
      choix: [{ professeurId: ancien._id, montantInitial: 100, reportActif: false }],
    });
    assert.equal(reponse.statusCode, 200);
  });

  it('POST /api/annees/cloture refuse un élément de choix qui n’est pas un objet, sans rien écrire', async () => {
    const durand = await creerProfesseur('Durand');
    const valide = { professeurId: durand._id, montantInitial: 100, reportActif: false };
    for (const choix of [[null], ['texte'], [42], [valide, null], [[]]]) {
      const reponse = await cloturer({ anneeSource: '2026-2027', anneeCible: '2027-2028', choix });
      assert.equal(reponse.statusCode, 400, JSON.stringify(choix));
      assert.deepEqual(Object.keys(reponse.json()).sort(), ['details', 'message']);
    }
    assert.equal(await db.collection('dotations').countDocuments(), 0);
    assert.equal(await parametres.lire(), null);
  });

  it('POST /api/annees/cloture refuse un choix absent ou invalide, sans rien écrire', async () => {
    const durand = await creerProfesseur('Durand');
    const base = { anneeSource: '2026-2027', anneeCible: '2027-2028' };
    const invalides = [
      undefined,
      'non',
      [{ professeurId: durand._id, montantInitial: 12.5, reportActif: false }],
      [{ professeurId: durand._id, montantInitial: -1, reportActif: false }],
      [{ professeurId: durand._id, montantInitial: 100, reportActif: 'oui' }],
      [{ professeurId: durand._id, montantInitial: 100, reportActif: true }, { professeurId: durand._id, montantInitial: 100, reportActif: true }],
    ];
    for (const choix of invalides) {
      assert.equal((await cloturer({ ...base, choix })).statusCode, 400, JSON.stringify(choix));
    }
    assert.equal((await dotations.anneesConnues()).length, 0);
    assert.equal(await parametres.lire(), null);
  });
});
