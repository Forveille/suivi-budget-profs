import { describe, it, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { avantChaque, apresTout } from '../aide/base.js';
import { creerApplication, connexion, creerAdministrateur } from '../aide/application.js';
import { creerDepotProfesseurs } from '../../src/depots/professeurs.js';
import { creerDepotDotations } from '../../src/depots/dotations.js';
import { creerDepotDepenses } from '../../src/depots/depenses.js';
import { creerDepotParametres } from '../../src/depots/parametres.js';

describe('route de synthèse', () => {
  let db;
  let app;
  let cookie;
  let professeurs;
  let dotations;
  let depenses;

  beforeEach(async () => {
    db = await avantChaque();
    app = creerApplication(db);
    const admin = await creerAdministrateur(db);
    cookie = await connexion(app, admin.identifiant, admin.motDePasse);
    professeurs = creerDepotProfesseurs(db);
    dotations = creerDepotDotations(db);
    depenses = creerDepotDepenses(db);
  });
  afterEach(async () => {
    await app.close();
  });
  after(apresTout);

  const synthese = (requete = '?annee=2026') => app.inject({ method: 'GET', url: `/api/synthese${requete}`, headers: { cookie } });
  const creerProfesseur = async (nom, prenom = 'Anne', actif = true) => {
    const professeur = await professeurs.creer({ nom, prenom });
    return actif ? professeur : professeurs.modifier(professeur._id, { actif: false });
  };
  /**
   * Dote un professeur d'une tranche 1 de `montant` centimes exactement : la fiche de l'année
   * alloue la somme des montants (sans administratif, tout en tranche 1) et chaque centime
   * compte pour un « élève », si bien que la part de chacun vaut son montant.
   */
  const doter = async (professeur, annee, montant, reportActif = false) => {
    await db.collection('annees').updateOne(
      { _id: annee },
      { $inc: { montantAlloueForce: montant }, $setOnInsert: { elevesEcole: 1, tauxParEleve: 0, tauxAdministratif: 0, partTranche1: 100, modifications: [] } },
      { upsert: true },
    );
    return dotations.enregistrer({ professeurId: professeur._id, annee, elevesTranche1: montant, elevesTranche2: null, reportActif });
  };
  const depenser = (professeur, annee, date, montant, libelle = `Achat du ${date}`, document = null) =>
    depenses.creer({ professeurId: professeur._id, annee, date, libelle, montant, document });

  it('GET /api/synthese rend une ligne par professeur avec son détail de dépenses', async () => {
    const durand = await creerProfesseur('Durand');
    const martin = await creerProfesseur('Martin', 'Paul');
    await doter(durand, '2026', 50000);
    await doter(martin, '2026', 30000);
    await depenser(durand, '2026', '2026-10-02', 1250, 'Cahiers');
    await depenser(durand, '2026', '2026-09-14', 5000, 'Manuels', {
      nomOrigine: 'facture.pdf', cheminRelatif: '2026/secret-facture.pdf', taille: 10, typeMime: 'application/pdf',
    });
    await depenser(durand, '2025', '2025-10-01', 999, 'Autre année');

    const reponse = await synthese();
    assert.equal(reponse.statusCode, 200);
    const corps = reponse.json();
    assert.equal(corps.annee, '2026');
    assert.deepEqual(corps.lignes.map((ligne) => ligne.nom), ['Durand', 'Martin']);

    const [ligneDurand, ligneMartin] = corps.lignes;
    assert.equal(ligneDurand.professeurId, durand._id);
    assert.equal(ligneDurand.prenom, 'Anne');
    assert.equal(ligneDurand.actif, true);
    assert.equal(ligneDurand.tranche1, 50000);
    assert.equal(ligneDurand.depense, 6250);
    assert.equal(ligneDurand.restant, 43750);
    assert.deepEqual(
      ligneDurand.depenses.map(({ _id, ...reste }) => reste),
      [
        { date: '2026-09-14', libelle: 'Manuels', montant: 5000, document: { nomOrigine: 'facture.pdf' } },
        { date: '2026-10-02', libelle: 'Cahiers', montant: 1250, document: null },
      ],
    );
    assert.match(ligneDurand.depenses[0]._id, /^[0-9a-f]{24}$/);
    assert.deepEqual(ligneMartin.depenses, []);
    assert.equal(ligneMartin.restant, 30000);
    assert.equal(reponse.body.includes('cheminRelatif'), false, 'le chemin disque ne sort pas de l’API');
    assert.equal(reponse.body.includes('secret-facture'), false);
  });

  it('GET /api/synthese rend des montants cohérents : les dépenses listées somment la ligne', async () => {
    const durand = await creerProfesseur('Durand');
    await doter(durand, '2026', 100000);
    for (const [date, montant] of [['2026-09-01', 1999], ['2026-09-02', 1], ['2026-11-20', 33333]]) {
      await depenser(durand, '2026', date, montant);
    }
    const [ligne] = (await synthese()).json().lignes;
    assert.equal(ligne.depenses.length, 3);
    const somme = ligne.depenses.reduce((total, depense) => total + depense.montant, 0);
    assert.equal(ligne.depense, somme, 'le dépensé de la ligne égale la somme des dépenses listées');
    assert.equal(ligne.restant, ligne.dotation - ligne.depense);
    assert.equal(ligne.dotation, ligne.tranche1 + ligne.tranche2 + ligne.report);
  });

  it('GET /api/synthese inclut un professeur désactivé qui porte des dépenses sur l’année', async () => {
    const parti = await creerProfesseur('Parti', 'Luc', false);
    await depenser(parti, '2026', '2026-09-20', 700);
    const { lignes, totaux } = (await synthese()).json();
    assert.equal(lignes.length, 1);
    assert.equal(lignes[0].nom, 'Parti');
    assert.equal(lignes[0].actif, false);
    assert.equal(lignes[0].depense, 700);
    assert.equal(lignes[0].restant, -700);
    assert.deepEqual(totaux, { tranche1: 0, tranche2: 0, dotation: 0, depense: 700, restant: -700 });
  });

  it('GET /api/synthese inclut un professeur désactivé qui porte une dotation sur l’année', async () => {
    const parti = await creerProfesseur('Parti', 'Luc', false);
    await doter(parti, '2026', 8000);
    const { lignes } = (await synthese()).json();
    assert.deepEqual(lignes.map((ligne) => [ligne.nom, ligne.actif, ligne.restant]), [['Parti', false, 8000]]);
  });

  it('GET /api/synthese exclut un professeur désactivé sans dotation ni dépense sur l’année', async () => {
    const parti = await creerProfesseur('Parti', 'Luc', false);
    await doter(parti, '2025', 8000);
    await depenser(parti, '2025', '2025-10-01', 100);
    const actif = await creerProfesseur('Actif');
    const { lignes } = (await synthese()).json();
    assert.deepEqual(lignes.map((ligne) => ligne.professeurId), [actif._id]);
  });

  it('GET /api/synthese fait apparaître le report dans la dotation', async () => {
    const durand = await creerProfesseur('Durand');
    await doter(durand, '2025', 40000);
    await depenser(durand, '2025', '2025-10-01', 15000);
    await doter(durand, '2026', 20000, true);
    await depenser(durand, '2026', '2026-10-01', 5000);
    const [ligne] = (await synthese()).json().lignes;
    assert.equal(ligne.tranche1, 20000);
    assert.equal(ligne.report, 25000);
    assert.equal(ligne.dotation, 45000);
    assert.equal(ligne.depense, 5000);
    assert.equal(ligne.restant, 40000);
    assert.deepEqual(ligne.depenses.map((depense) => depense.montant), [5000], 'seules les dépenses de l’année demandée sont listées');
  });

  it('GET /api/synthese totalise dotation, dépensé et restant', async () => {
    const durand = await creerProfesseur('Durand');
    const martin = await creerProfesseur('Martin');
    const parti = await creerProfesseur('Parti', 'Luc', false);
    await doter(durand, '2026', 50000);
    await doter(martin, '2026', 30000);
    await doter(parti, '2026', 1000);
    await depenser(durand, '2026', '2026-10-01', 12000);
    await depenser(martin, '2026', '2026-10-02', 35000);
    const { lignes, totaux } = (await synthese()).json();
    assert.deepEqual(totaux, { tranche1: 81000, tranche2: 0, dotation: 81000, depense: 47000, restant: 34000 });
    assert.equal(totaux.dotation, lignes.reduce((somme, ligne) => somme + ligne.dotation, 0));
    assert.equal(totaux.depense, lignes.reduce((somme, ligne) => somme + ligne.depense, 0));
    assert.equal(totaux.restant, totaux.dotation - totaux.depense);
  });

  it('GET /api/synthese sans annee utilise l’année courante', async () => {
    await creerDepotParametres(db).ecrire({ anneeCourante: '2026' });
    const durand = await creerProfesseur('Durand');
    await doter(durand, '2026', 50000);
    await doter(durand, '2025', 1);
    const corps = (await synthese('')).json();
    assert.equal(corps.annee, '2026');
    assert.equal(corps.lignes[0].tranche1, 50000);
  });

  it('GET /api/synthese sans annee ni paramètre enregistré rend une synthèse vide', async () => {
    await creerProfesseur('Durand');
    const reponse = await synthese('');
    assert.equal(reponse.statusCode, 200);
    assert.deepEqual(reponse.json(), { annee: null, repartition: { complete: false, montantAlloue: null, administratif: null, aPartager: null, enveloppe1: null, enveloppe2: null, reverse: 0, reversements: [], enveloppe2Totale: null, tranche2Repartie: false }, lignes: [], totaux: { tranche1: 0, tranche2: 0, dotation: 0, depense: 0, restant: 0 } });
  });

  it('GET /api/synthese?annee=toto rend 400 avec details', async () => {
    const reponse = await synthese('?annee=toto');
    assert.equal(reponse.statusCode, 400);
    assert.equal(reponse.json().details.champ, 'annee');
    assert.equal(typeof reponse.json().message, 'string');
  });

  it('GET /api/synthese?annee répété rend 400 avec details', async () => {
    const reponse = await synthese('?annee=2026&annee=2026');
    assert.equal(reponse.statusCode, 400);
    assert.equal(reponse.json().details.champ, 'annee');
  });

  it('GET /api/synthese sur une année inconnue rend des lignes vides et des totaux nuls', async () => {
    const parti = await creerProfesseur('Parti', 'Luc', false);
    await doter(parti, '2026', 50000);
    const reponse = await synthese('?annee=2031');
    assert.equal(reponse.statusCode, 200);
    assert.deepEqual(reponse.json(), { annee: '2031', repartition: { complete: false, montantAlloue: null, administratif: null, aPartager: null, enveloppe1: null, enveloppe2: null, reverse: 0, reversements: [], enveloppe2Totale: null, tranche2Repartie: false }, lignes: [], totaux: { tranche1: 0, tranche2: 0, dotation: 0, depense: 0, restant: 0 } });
  });

  it('GET /api/synthese sur une année sans donnée garde les professeurs actifs à zéro', async () => {
    const durand = await creerProfesseur('Durand');
    await doter(durand, '2026', 50000);
    const { lignes, totaux } = (await synthese('?annee=2031')).json();
    assert.equal(lignes.length, 1);
    assert.deepEqual(
      { ...lignes[0], professeurId: undefined },
      { professeurId: undefined, nom: 'Durand', prenom: 'Anne', actif: true, tranche1: 0, tranche2: 0, report: 0, dotation: 0, depense: 0, reverse: 0, restant: 0, depenses: [] },
    );
    assert.deepEqual(totaux, { tranche1: 0, tranche2: 0, dotation: 0, depense: 0, restant: 0 });
  });

  it('GET /api/synthese porte les deux tranches et le détail du calcul de l’année', async () => {
    const durand = await creerProfesseur('Durand');
    const martin = await creerProfesseur('Martin', 'Paul');
    await db.collection('annees').insertOne({ _id: '2027', elevesEcole: 140, montantAlloueForce: null, tauxParEleve: 5250, tauxAdministratif: 1250, partTranche1: 75, modifications: [] });
    await dotations.enregistrer({ professeurId: durand._id, annee: '2027', elevesTranche1: 100, elevesTranche2: 23, reportActif: false });
    await dotations.enregistrer({ professeurId: martin._id, annee: '2027', elevesTranche1: 40, elevesTranche2: 121, reportActif: false });
    const corps = (await synthese('?annee=2027')).json();
    assert.deepEqual(corps.repartition, { complete: true, montantAlloue: 735000, administratif: 175000, aPartager: 560000, enveloppe1: 420000, enveloppe2: 140000, reverse: 0, reversements: [], enveloppe2Totale: 140000, tranche2Repartie: true });
    assert.deepEqual(corps.lignes.map((l) => [l.tranche1, l.tranche2, l.dotation]), [[300000, 22361, 322361], [120000, 117639, 237639]]);
    assert.deepEqual([corps.totaux.tranche1, corps.totaux.tranche2, corps.totaux.dotation], [420000, 140000, 560000]);
  });
});
