import { describe, it, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ObjectId } from 'mongodb';
import { avantChaque, apresTout } from '../aide/base.js';
import { creerApplication, connexion, creerAdministrateur, creerProfesseurAvecCompte } from '../aide/application.js';
import { creerDossierTemporaire, supprimerDossierTemporaire } from '../aide/multipart.js';
import { creerDepotDotations } from '../../src/depots/dotations.js';
import { creerDepotDepenses } from '../../src/depots/depenses.js';
import { creerDepotParametres } from '../../src/depots/parametres.js';

const CHAMPS_ESPACE = [
  'annee', 'annees', 'depense', 'depenses', 'dotation', 'professeur', 'restant', 'tranche1', 'tranche1Etat', 'tranche2', 'tranche2Etat',
];
const CHAMPS_DEPENSE = ['_id', 'date', 'document', 'libelle', 'montant'];

describe('espace professeur', () => {
  let db;
  let app;
  let dossier;
  let cookie;
  let anne;
  let paul;
  let dotations;
  let depenses;

  beforeEach(async () => {
    db = await avantChaque();
    dossier = await creerDossierTemporaire();
    app = creerApplication(db, { dossierDocuments: dossier });
    ({ professeur: anne } = await creerProfesseurAvecCompte(db));
    ({ professeur: paul } = await creerProfesseurAvecCompte(db, { nom: 'Martin', prenom: 'Paul' }));
    cookie = await connexion(app, 'anne.durand');
    dotations = creerDepotDotations(db);
    depenses = creerDepotDepenses(db);
    await creerDepotParametres(db).ecrire({ anneeCourante: '2026' });
  });
  afterEach(async () => {
    await app.close();
    await supprimerDossierTemporaire(dossier);
  });
  after(apresTout);

  const monEspace = (requete = '', entetes = { cookie }) =>
    app.inject({ method: 'GET', url: `/api/mon-espace${requete}`, headers: entetes });
  /**
   * Dote un professeur d'une tranche 1 de `montant` centimes exactement : la fiche de l'année
   * alloue la somme des montants (sans administratif, tout en tranche 1) et chaque centime
   * compte pour un « élève », si bien que la part de chacun vaut son montant.
   */
  const doter = async (professeur, annee, montant) => {
    await db.collection('annees').updateOne(
      { _id: annee },
      { $inc: { montantAlloueForce: montant }, $setOnInsert: { elevesEcole: 1, tauxParEleve: 0, tauxAdministratif: 0, partTranche1: 100, modifications: [] } },
      { upsert: true },
    );
    return dotations.enregistrer({ professeurId: professeur._id, annee, elevesTranche1: montant, elevesTranche2: null });
  };
  const depenser = (professeur, annee, date, montant, libelle = `Achat du ${date}`, document = null) =>
    depenses.creer({ professeurId: professeur._id, annee, date, libelle, montant, document });

  /** Dépense accompagnée d'un justificatif réellement présent dans le dossier jetable. */
  async function depenserAvecJustificatif(professeur, annee, montant, nomOrigine = 'facture.pdf') {
    const cheminRelatif = `${annee}/${professeur._id}-${nomOrigine}`;
    await mkdir(path.join(dossier, annee), { recursive: true });
    await writeFile(path.join(dossier, cheminRelatif), `%PDF-1.4 ${nomOrigine}`);
    return depenser(professeur, annee, '2026-09-14', montant, 'Manuels', {
      nomOrigine, cheminRelatif, taille: `%PDF-1.4 ${nomOrigine}`.length, typeMime: 'application/pdf',
    });
  }

  describe('GET /api/mon-espace', () => {
    it('rend le solde et les dépenses du professeur connecté', async () => {
      await doter(anne, '2026', 50000);
      await depenser(anne, '2026', '2026-10-02', 1250, 'Cahiers');
      await depenserAvecJustificatif(anne, '2026', 5000);
      await depenser(anne, '2025', '2025-10-01', 999, 'Année passée');

      const reponse = await monEspace('?annee=2026');
      assert.equal(reponse.statusCode, 200);
      const corps = reponse.json();
      assert.deepEqual(Object.keys(corps).sort(), CHAMPS_ESPACE);
      assert.equal(corps.annee, '2026');
      assert.deepEqual(corps.professeur, { nom: 'Durand', prenom: 'Anne' });
      assert.equal(corps.tranche1, 50000);
      assert.equal(corps.dotation, 50000);
      assert.equal(corps.depense, 6250);
      assert.equal(corps.restant, 43750);
      assert.deepEqual(corps.annees, ['2025', '2026']);

      // Triées par date, et seulement celles de l'année demandée.
      assert.deepEqual(
        corps.depenses.map(({ _id, ...reste }) => reste),
        [
          { date: '2026-09-14', libelle: 'Manuels', montant: 5000, document: { nomOrigine: 'facture.pdf' } },
          { date: '2026-10-02', libelle: 'Cahiers', montant: 1250, document: null },
        ],
      );
      for (const depense of corps.depenses) assert.deepEqual(Object.keys(depense).sort(), CHAMPS_DEPENSE);
      assert.equal(reponse.body.includes('cheminRelatif'), false, 'le chemin disque ne sort pas de l’API');
      assert.equal(reponse.body.includes('professeurId'), false, 'aucun identifiant de professeur ne sort de l’API');
    });

    it('sans « annee », rend l’année courante des paramètres', async () => {
      await doter(anne, '2026', 42000);
      const corps = (await monEspace()).json();
      assert.equal(corps.annee, '2026');
      assert.equal(corps.dotation, 42000);
    });

    it('donne accès aux années passées du professeur', async () => {
      await doter(anne, '2025', 30000);
      await depenser(anne, '2025', '2025-11-03', 2000, 'Craies');
      await doter(anne, '2026', 50000);

      const corps = (await monEspace('?annee=2025')).json();
      assert.equal(corps.annee, '2025');
      assert.equal(corps.tranche1, 30000);
      assert.equal(corps.depense, 2000);
      assert.equal(corps.restant, 28000);
      assert.deepEqual(corps.depenses.map((depense) => depense.libelle), ['Craies']);
      assert.deepEqual(corps.annees, ['2025', '2026']);
    });

    it('ne reporte jamais le restant de l’année précédente', async () => {
      await doter(anne, '2025', 50000);
      await depenser(anne, '2025', '2025-11-03', 10000, 'Craies');
      await doter(anne, '2026', 30000);

      const corps = (await monEspace('?annee=2026')).json();
      assert.equal(corps.tranche1, 30000);
      assert.equal(corps.dotation, 30000);
      assert.equal(corps.restant, 30000);
    });

    it('ignore un « professeurId » ajouté à la main', async () => {
      await doter(anne, '2026', 50000);
      await doter(paul, '2026', 777777);
      await depenser(paul, '2026', '2026-09-01', 123456, 'Secret de Paul');

      const attendu = (await monEspace('?annee=2026')).body;
      const falsifications = [
        `?annee=2026&professeurId=${paul._id}`,
        `?professeurId=${paul._id}&annee=2026`,
        `?annee=2026&professeurId=${anne._id}`,
        '?annee=2026&professeurId=',
      ];
      for (const requete of falsifications) {
        const reponse = await monEspace(requete);
        assert.equal(reponse.statusCode, 200, requete);
        assert.equal(reponse.body, attendu, `« ${requete} » a changé la réponse`);
      }
    });

    it('ne rend aucune donnée d’un autre professeur', async () => {
      await doter(anne, '2026', 50000);
      await depenser(anne, '2026', '2026-10-02', 1250, 'Cahiers');
      await doter(paul, '2026', 777777);
      await depenserAvecJustificatif(paul, '2026', 123456, 'facture-de-paul.pdf');
      await depenser(paul, '2024', '2024-10-02', 424242, 'Vieil achat de Paul');

      const corps = (await monEspace('?annee=2026')).body;
      for (const trace of ['Martin', 'Paul', '777777', '123456', '424242', 'facture-de-paul', paul._id]) {
        assert.equal(corps.includes(trace), false, `« ${trace} » ne doit pas figurer dans la réponse`);
      }
      // Ni total d'école, ni liste de professeurs : les seules années citées sont les siennes.
      assert.deepEqual(Object.keys(JSON.parse(corps)).sort(), CHAMPS_ESPACE);
      assert.deepEqual(JSON.parse(corps).annees, ['2026']);
    });

    it('rend 400 sur une année mal formée', async () => {
      for (const annee of ['2026-2027', '1999', 'toute', '']) {
        const reponse = await monEspace(`?annee=${annee}`);
        assert.equal(reponse.statusCode, 400, annee);
        assert.deepEqual(Object.keys(reponse.json()).sort(), ['details', 'message']);
      }
    });

    it('rend 200 et des zéros sur une année où le professeur n’a rien', async () => {
      await doter(anne, '2026', 50000);
      const reponse = await monEspace('?annee=2030');
      assert.equal(reponse.statusCode, 200);
      const corps = reponse.json();
      assert.equal(corps.annee, '2030');
      assert.deepEqual(corps.professeur, { nom: 'Durand', prenom: 'Anne' });
      assert.equal(corps.tranche1, 0);
      assert.equal(corps.dotation, 0);
      assert.equal(corps.depense, 0);
      assert.equal(corps.restant, 0);
      assert.deepEqual(corps.depenses, []);
      assert.deepEqual(corps.annees, ['2026']);
    });

    it('rend 404 quand le compte n’est rattaché à aucun professeur existant', async () => {
      await db.collection('professeurs').deleteOne({ _id: new ObjectId(anne._id) });
      const reponse = await monEspace('?annee=2026');
      assert.equal(reponse.statusCode, 404);
      assert.deepEqual(Object.keys(reponse.json()).sort(), ['details', 'message']);
      // Message propre à la situation, et non le 404 d'adresse inconnue : la route a bien répondu.
      assert.match(reponse.json().message, /professeur/i);
    });

    it('rend 403 pour un administrateur', async () => {
      await creerAdministrateur(db);
      const cookieAdministrateur = await connexion(app, 'gestion');
      const reponse = await monEspace('?annee=2026', { cookie: cookieAdministrateur });
      assert.equal(reponse.statusCode, 403);
    });
  });

  describe('GET /api/mon-espace, deux tranches', () => {
    const fiche = (annee) => db.collection('annees').insertOne({
      _id: annee, elevesEcole: 140, montantAlloueForce: null, tauxParEleve: 5250, tauxAdministratif: 1250, partTranche1: 75, modifications: [],
    });
    const effectifs = (professeur, annee, elevesTranche1, elevesTranche2 = null) =>
      dotations.enregistrer({ professeurId: professeur._id, annee, elevesTranche1, elevesTranche2 });

    it('montre la tranche 1, puis « en septembre », puis la tranche 2 une fois répartie', async () => {
      await fiche('2026');
      await effectifs(anne, '2026', 100);
      await effectifs(paul, '2026', 40);
      let corps = (await monEspace('?annee=2026')).json();
      assert.deepEqual([corps.tranche1, corps.tranche1Etat, corps.tranche2, corps.tranche2Etat], [300000, 'repartie', 0, 'en-septembre']);

      await db.collection('dotations').updateOne({ professeurId: anne._id }, { $set: { elevesTranche2: 23 } });
      await db.collection('dotations').updateOne({ professeurId: paul._id }, { $set: { elevesTranche2: 121 } });
      corps = (await monEspace('?annee=2026')).json();
      assert.deepEqual([corps.tranche2, corps.tranche2Etat, corps.dotation], [22361, 'repartie', 322361]);
    });

    it('ne laisse rien voir des effectifs, des parts ni des chiffres de l’école', async () => {
      await fiche('2026');
      await effectifs(anne, '2026', 100, 23);
      await effectifs(paul, '2026', 40, 121);
      const reponse = await monEspace('?annee=2026');
      assert.deepEqual(Object.keys(reponse.json()).sort(), CHAMPS_ESPACE);
      for (const fuite of ['eleves', 'enveloppe', 'part1', 'part2', 'administratif', 'Alloue', '117639', '120000']) {
        assert.equal(reponse.body.includes(fuite), false, fuite);
      }
    });

    it('une année passée sans tranche 2 est « non répartie »', async () => {
      await fiche('2025');
      await effectifs(anne, '2025', 140);
      const corps = (await monEspace('?annee=2025')).json();
      assert.equal(corps.tranche2Etat, 'non-repartie');
    });

    it('une tranche 1 sans aucun effectif saisi est « non répartie », pas 0 €', async () => {
      await fiche('2026');
      await effectifs(anne, '2026', null);
      const corps = (await monEspace('?annee=2026')).json();
      assert.deepEqual([corps.tranche1Etat, corps.tranche2Etat], ['non-repartie', 'en-septembre']);
    });

    it('une année sans fiche est « à saisir », et le restant vaut moins les dépenses', async () => {
      await fiche('2025');
      await effectifs(anne, '2025', 140);
      await effectifs(anne, '2026', 10, null);
      await depenser(anne, '2026', '2026-03-01', 1000);
      const reponse = await monEspace('?annee=2026');
      assert.equal(reponse.statusCode, 200);
      const corps = reponse.json();
      assert.deepEqual([corps.tranche1Etat, corps.tranche2Etat, corps.tranche1, corps.tranche2], ['a-saisir', 'a-saisir', 0, 0]);
      assert.equal(corps.restant, -1000);
    });
  });

  describe('GET /api/mon-espace/depenses/:id/document', () => {
    const document = (id, entetes = { cookie }) =>
      app.inject({ method: 'GET', url: `/api/mon-espace/depenses/${id}/document`, headers: entetes });

    it('télécharge son justificatif', async () => {
      const depense = await depenserAvecJustificatif(anne, '2026', 5000);
      const reponse = await document(depense._id);
      assert.equal(reponse.statusCode, 200);
      assert.equal(reponse.headers['content-type'], 'application/pdf');
      assert.equal(reponse.headers['content-disposition'], 'attachment; filename*=UTF-8\'\'facture.pdf');
      assert.equal(reponse.headers['x-content-type-options'], 'nosniff');
      assert.equal(reponse.body, '%PDF-1.4 facture.pdf');
    });

    it('affiche son justificatif dans la page avec ?apercu=1, jamais celui d’un collègue', async () => {
      const deAnne = await depenserAvecJustificatif(anne, '2026', 5000);
      const dePaul = await depenserAvecJustificatif(paul, '2026', 123456, 'facture-de-paul.pdf');
      const sienne = await app.inject({ method: 'GET', url: `/api/mon-espace/depenses/${deAnne._id}/document?apercu=1`, headers: { cookie } });
      assert.equal(sienne.statusCode, 200);
      assert.equal(sienne.headers['content-disposition'], 'inline; filename*=UTF-8\'\'facture.pdf');
      const collegue = await app.inject({ method: 'GET', url: `/api/mon-espace/depenses/${dePaul._id}/document?apercu=1`, headers: { cookie } });
      assert.equal(collegue.statusCode, 404);
    });

    it('rend le même 404 sur la dépense d’un collègue, une dépense inconnue, un identifiant mal formé ou une dépense sans justificatif', async () => {
      const deAnne = await depenserAvecJustificatif(anne, '2026', 5000);
      const dePaul = await depenserAvecJustificatif(paul, '2026', 123456, 'facture-de-paul.pdf');
      const sansJustificatif = await depenser(anne, '2026', '2026-10-02', 1250, 'Cahiers');

      const refus = [];
      for (const id of [dePaul._id, '0123456789abcdef01234567', 'pas-un-identifiant', sansJustificatif._id]) {
        const reponse = await document(id);
        assert.equal(reponse.statusCode, 404, id);
        refus.push(reponse.body);
      }
      // Même réponse mot pour mot : un 403, ou un message différent, confirmerait l'existence de la dépense.
      assert.equal(new Set(refus).size, 1, `réponses de refus distinctes : ${refus.join(' | ')}`);
      assert.equal(refus[0].includes('facture-de-paul'), false);

      // La sienne reste accessible : le refus vient bien du périmètre, pas d'une route cassée.
      assert.equal((await document(deAnne._id)).statusCode, 200);
    });

    it('rend 403 pour un administrateur', async () => {
      const depense = await depenserAvecJustificatif(anne, '2026', 5000);
      await creerAdministrateur(db);
      const cookieAdministrateur = await connexion(app, 'gestion');
      assert.equal((await document(depense._id, { cookie: cookieAdministrateur })).statusCode, 403);
    });
  });
});
