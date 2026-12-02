import { describe, it, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { avantChaque, apresTout } from '../aide/base.js';
import { creerApplication, connexion, creerAdministrateur } from '../aide/application.js';
import { creerDepotProfesseurs } from '../../src/depots/professeurs.js';
import { creerDepotParametres } from '../../src/depots/parametres.js';
import { TAUX_DEFAUT } from '../../src/domaine/repartition.js';

/** Les trois taux par élève (en centimes) qu'on peut saisir ; la part des tranches ne se saisit pas. */
const DEFAUT = { tauxParEleve: 5250, tauxAdministratif: 1250, tauxExtraScolaire: 4250 };
const NOUVEAUX = { tauxParEleve: 6000, tauxAdministratif: 1500, tauxExtraScolaire: 4000 };

describe('taux par élève modifiables', () => {
  let db;
  let app;
  let cookie;
  let prof;

  beforeEach(async () => {
    db = await avantChaque();
    app = creerApplication(db);
    const admin = await creerAdministrateur(db);
    cookie = await connexion(app, admin.identifiant, admin.motDePasse);
    prof = await creerDepotProfesseurs(db).creer({ nom: 'Durand', prenom: 'Anne' });
    await creerDepotParametres(db).ecrire({ anneeCourante: '2026' });
  });
  afterEach(async () => {
    await app.close();
  });
  after(apresTout);

  const appeler = (method, url, payload) => app.inject({ method, url, payload, headers: { cookie } });
  const ficher2026 = (taux = {}) => db.collection('annees').insertOne({ _id: '2026', elevesEcole: 140, montantAlloueForce: null, ...TAUX_DEFAUT, ...taux, modifications: [] });
  const fiche = (annee) => db.collection('annees').findOne({ _id: annee });

  describe('GET /api/annees/:annee', () => {
    it('should rendre les taux de l’année, sinon ceux par défaut', async () => {
      assert.deepEqual((await appeler('GET', '/api/annees/2026')).json().taux, DEFAUT);
      await ficher2026(NOUVEAUX);
      assert.deepEqual((await appeler('GET', '/api/annees/2026')).json().taux, NOUVEAUX);
    });
  });

  describe('PUT /api/annees/:annee (administration)', () => {
    it('should recalculer les montants avec les nouveaux taux, motif exigé et journalisé', async () => {
      await ficher2026();
      const sansMotif = await appeler('PUT', '/api/annees/2026', NOUVEAUX);
      assert.equal(sansMotif.statusCode, 400);
      assert.equal(sansMotif.json().details.champ, 'motif');
      assert.equal((await fiche('2026')).tauxParEleve, 5250, 'rien n’est écrit sans motif');

      const reponse = await appeler('PUT', '/api/annees/2026', { ...NOUVEAUX, motif: 'Nouveau barème' });
      assert.equal(reponse.statusCode, 200, reponse.body);
      const vue = reponse.json();
      assert.deepEqual(vue.taux, NOUVEAUX);
      assert.equal(vue.montantAlloue, 140 * 6000);
      assert.equal(vue.administratif, 140 * 1500);
      assert.equal(vue.extraScolaire, 140 * 4000);
      assert.equal(vue.aPartager, 140 * 6000 - 140 * 1500, 'à partager = montant alloué − budget de l’école');
      const journal = (await fiche('2026')).modifications;
      assert.deepEqual(journal.map((m) => [m.champ, m.ancienneValeur, m.nouvelleValeur, m.motif]), [
        ['tauxParEleve', 5250, 6000, 'Nouveau barème'],
        ['tauxAdministratif', 1250, 1500, 'Nouveau barème'],
        ['tauxExtraScolaire', 4250, 4000, 'Nouveau barème'],
      ]);
    });

    it('should accepter un seul taux, sans toucher aux autres', async () => {
      await ficher2026();
      const reponse = await appeler('PUT', '/api/annees/2026', { tauxExtraScolaire: 5000, motif: 'Sortie de fin d’année' });
      assert.equal(reponse.statusCode, 200, reponse.body);
      assert.deepEqual(reponse.json().taux, { ...DEFAUT, tauxExtraScolaire: 5000 });
    });

    it('should refuser une part de l’école plus grande que le montant par élève, sans rien écrire', async () => {
      await ficher2026();
      const reponse = await appeler('PUT', '/api/annees/2026', { tauxAdministratif: 6000, motif: 'essai' });
      assert.equal(reponse.statusCode, 400);
      assert.match(reponse.json().message, /ne couvre pas la part de l’école/);
      assert.equal((await fiche('2026')).tauxAdministratif, 1250);
    });

    it('should refuser un taux qui n’est pas un entier de centimes positif ou nul', async () => {
      await ficher2026();
      for (const tauxParEleve of [-1, 52.5, '5250', null]) {
        const reponse = await appeler('PUT', '/api/annees/2026', { tauxParEleve, motif: 'essai' });
        assert.equal(reponse.statusCode, 400, String(tauxParEleve));
        assert.equal(reponse.json().details.champ, 'tauxParEleve');
      }
    });

    it('should créer la fiche d’une année sans fiche avec les taux saisis', async () => {
      const reponse = await appeler('PUT', '/api/annees/2026', { elevesEcole: 140, ...NOUVEAUX });
      assert.equal(reponse.statusCode, 200, reponse.body);
      const creee = await fiche('2026');
      assert.deepEqual([creee.tauxParEleve, creee.tauxAdministratif, creee.tauxExtraScolaire, creee.partTranche1], [6000, 1500, 4000, 75]);
    });
  });

  describe('création de l’année suivante', () => {
    it('GET /api/annees/cloture should proposer les taux de l’année source, sinon ceux par défaut', async () => {
      assert.deepEqual((await appeler('GET', '/api/annees/cloture?annee=2026')).json().tauxProposes, DEFAUT);
      await ficher2026(NOUVEAUX);
      assert.deepEqual((await appeler('GET', '/api/annees/cloture?annee=2026')).json().tauxProposes, NOUVEAUX);
    });

    it('POST /api/annees/apercu should calculer avec les taux saisis et les rendre', async () => {
      const vue = (await appeler('POST', '/api/annees/apercu', {
        annee: '2027', elevesEcole: 140, montantAlloueForce: null, ...NOUVEAUX,
        effectifs: [{ professeurId: prof._id, elevesTranche1: 140, elevesTranche2: null }],
      })).json();
      assert.deepEqual(vue.taux, NOUVEAUX);
      assert.equal(vue.montantAlloue, 840000);
      assert.equal(vue.administratif, 210000);
      assert.equal(vue.extraScolaire, 560000);
      assert.equal(vue.aPartager, 630000);
    });

    it('POST /api/annees/apercu should refuser un taux invalide', async () => {
      const reponse = await appeler('POST', '/api/annees/apercu', { annee: '2027', elevesEcole: 140, montantAlloueForce: null, tauxExtraScolaire: -5, effectifs: [] });
      assert.equal(reponse.statusCode, 400);
      assert.equal(reponse.json().details.champ, 'tauxExtraScolaire');
    });

    it('POST /api/annees/cloture should enregistrer les taux saisis sur la nouvelle année', async () => {
      await ficher2026();
      const reponse = await appeler('POST', '/api/annees/cloture', {
        anneeSource: '2026', anneeCible: '2027', elevesEcole: 140, montantAlloueForce: null, ...NOUVEAUX,
        choix: [{ professeurId: prof._id, elevesTranche1: 140 }],
      });
      assert.equal(reponse.statusCode, 200, reponse.body);
      const creee = await fiche('2027');
      assert.deepEqual([creee.tauxParEleve, creee.tauxAdministratif, creee.tauxExtraScolaire, creee.partTranche1], [6000, 1500, 4000, 75]);
      assert.equal((await fiche('2026')).tauxParEleve, 5250, 'l’année source garde ses taux');
    });

    it('POST /api/annees/cloture sans taux should reprendre ceux de l’année source', async () => {
      await ficher2026(NOUVEAUX);
      await appeler('POST', '/api/annees/cloture', { anneeSource: '2026', anneeCible: '2027', elevesEcole: 140, montantAlloueForce: null, choix: [] });
      const creee = await fiche('2027');
      assert.deepEqual([creee.tauxParEleve, creee.tauxAdministratif, creee.tauxExtraScolaire], [6000, 1500, 4000]);
    });

    it('POST /api/annees/cloture should refuser un taux invalide ou une part de l’école trop grande, sans rien écrire', async () => {
      for (const taux of [{ tauxParEleve: 'abc' }, { tauxAdministratif: 9000 }]) {
        const reponse = await appeler('POST', '/api/annees/cloture', { anneeSource: '2026', anneeCible: '2027', elevesEcole: 140, montantAlloueForce: null, ...taux, choix: [] });
        assert.equal(reponse.statusCode, 400, JSON.stringify(taux));
      }
      assert.equal(await fiche('2027'), null);
    });
  });

  describe('pages des budgets à part', () => {
    it('GET /api/administratif et /api/extra-scolaire should rendre le taux par élève de l’année', async () => {
      await ficher2026(NOUVEAUX);
      assert.equal((await appeler('GET', '/api/administratif?annee=2026')).json().taux, 1500);
      assert.equal((await appeler('GET', '/api/extra-scolaire?annee=2026')).json().taux, 4000);
      assert.equal((await appeler('GET', '/api/extra-scolaire?annee=2030')).json().taux, null, 'sans fiche, pas de taux');
    });
  });
});
