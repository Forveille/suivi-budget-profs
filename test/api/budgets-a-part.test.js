import { describe, it, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { avantChaque, apresTout } from '../aide/base.js';
import { creerApplication, connexion, creerAdministrateur, creerProfesseurAvecCompte } from '../aide/application.js';
import { corpsMultipart, creerDossierTemporaire, supprimerDossierTemporaire, listerFichiers } from '../aide/multipart.js';
import { creerDepotParametres } from '../../src/depots/parametres.js';
import { TAUX_DEFAUT } from '../../src/domaine/repartition.js';

/** Les deux budgets à part : mêmes règles, adresses et collections distinctes. 140 élèves. */
const BUDGETS = [
  { nom: 'école', prefixe: 'administratif', collection: 'depensesAdministratives', budget: 175000, introuvable: 'Cette dépense de l’école n’existe pas.' },
  { nom: 'extra-scolaire', prefixe: 'extra-scolaire', collection: 'depensesExtraScolaires', budget: 595000, introuvable: 'Cette dépense extra-scolaire n’existe pas.' },
];

for (const cas of BUDGETS) describe(`routes du budget à part : ${cas.nom}`, () => {
  let db;
  let app;
  let dossier;
  let cookie;

  beforeEach(async () => {
    db = await avantChaque();
    dossier = await creerDossierTemporaire();
    app = creerApplication(db, { dossierDocuments: dossier });
    const admin = await creerAdministrateur(db);
    cookie = await connexion(app, admin.identifiant, admin.motDePasse);
    await creerDepotParametres(db).ecrire({ anneeCourante: '2026' });
    await db.collection('annees').insertOne({ _id: '2026', elevesEcole: 140, montantAlloueForce: null, ...TAUX_DEFAUT, modifications: [] });
  });
  afterEach(async () => {
    await app.close();
    await supprimerDossierTemporaire(dossier);
  });
  after(apresTout);

  const champsValides = (extra = {}) => ({ annee: '2026', date: '2026-01-12', libelle: 'Ramettes papier', montant: '15240', ...extra });
  const pdf = (extra = {}) => ({ nomOrigine: 'Facture.pdf', typeMime: 'application/pdf', contenu: '%PDF-1.4 contenu', ...extra });
  const envoyer = (method, url, champs, fichiers = [], avecCookie = cookie) => {
    const { payload, headers } = corpsMultipart(champs, fichiers);
    return app.inject({ method, url, payload, headers: { ...headers, cookie: avecCookie } });
  };
  const creer = (champs = champsValides(), fichiers = []) => envoyer('POST', `/api/${cas.prefixe}/depenses`, champs, fichiers);
  const lire = async (requete = `/api/${cas.prefixe}`) => {
    const reponse = await app.inject({ method: 'GET', url: requete, headers: { cookie } });
    assert.equal(reponse.statusCode, 200, reponse.body);
    return reponse.json();
  };

  describe('GET /api/:budget', () => {
    it(`should rendre budget ${cas.budget}, dépensé et reste après deux dépenses`, async () => {
      assert.equal((await creer()).statusCode, 201);
      assert.equal((await creer(champsValides({ libelle: 'Crayons, livrets', montant: '8520', date: '2026-02-03' }))).statusCode, 201);
      const vue = await lire();
      assert.equal(vue.annee, '2026');
      assert.equal(vue.budget, cas.budget);
      assert.equal(vue.depense, 23760);
      assert.equal(vue.reste, cas.budget - 23760);
      assert.deepEqual(vue.depenses.map((d) => [d.libelle, d.montant, d.date]), [['Ramettes papier', 15240, '2026-01-12'], ['Crayons, livrets', 8520, '2026-02-03']]);
    });

    it('should garder le budget quand le montant alloué est forcé', async () => {
      await db.collection('annees').updateOne({ _id: '2026' }, { $set: { montantAlloueForce: 800000 } });
      assert.equal((await lire()).budget, cas.budget);
    });

    it('should rendre budget et reste null sans élèves de l’école, et accepter la saisie', async () => {
      await db.collection('annees').updateOne({ _id: '2026' }, { $set: { elevesEcole: null } });
      assert.equal((await creer()).statusCode, 201);
      const vue = await lire();
      assert.equal(vue.budget, null);
      assert.equal(vue.reste, null);
      assert.equal(vue.depense, 15240);
    });

    it('should rendre budget et reste null pour une année sans fiche', async () => {
      const vue = await lire(`/api/${cas.prefixe}?annee=2031`);
      assert.deepEqual(vue, { annee: '2031', budget: null, taux: null, depense: 0, reste: null, depenses: [] });
    });

    it('should rendre un reste négatif en cas de dépassement', async () => {
      assert.equal((await creer(champsValides({ montant: String(cas.budget + 25000) }))).statusCode, 201);
      assert.equal((await lire()).reste, -25000);
    });

    it('should refuser une année mal formée', async () => {
      const reponse = await app.inject({ method: 'GET', url: `/api/${cas.prefixe}?annee=26`, headers: { cookie } });
      assert.equal(reponse.statusCode, 400);
      assert.equal(reponse.json().details.champ, 'annee');
    });
  });

  describe('POST /api/:budget/depenses', () => {
    it('should enregistrer le justificatif sous 2026/<id>-<nom> sans exposer le chemin', async () => {
      const reponse = await creer(champsValides(), [pdf()]);
      assert.equal(reponse.statusCode, 201);
      const corps = reponse.json();
      assert.deepEqual(corps.document, { nomOrigine: 'Facture.pdf', taille: 16, typeMime: 'application/pdf' });
      assert.equal(JSON.stringify(corps).includes('cheminRelatif'), false);
      const stockee = await db.collection(cas.collection).findOne({});
      assert.equal(stockee.document.cheminRelatif, `2026/${corps._id}-Facture.pdf`);
      assert.equal(stockee.professeurId, undefined, 'aucun professeur');
      assert.equal(await readFile(path.join(dossier, stockee.document.cheminRelatif), 'utf8'), '%PDF-1.4 contenu');
      assert.equal(await db.collection('depenses').countDocuments(), 0);
    });

    for (const [extra, champ] of [[{ libelle: '  ' }, 'libelle'], [{ montant: '0' }, 'montant'], [{ date: '2026-02-30' }, 'date'], [{ annee: 'deux' }, 'annee']]) {
      it(`should refuser ${JSON.stringify(extra)} sans rien écrire`, async () => {
        const reponse = await creer(champsValides(extra), [pdf()]);
        assert.equal(reponse.statusCode, 400);
        assert.equal(reponse.json().details.champ, champ);
        assert.equal(await db.collection(cas.collection).countDocuments(), 0);
        assert.deepEqual(await listerFichiers(dossier), []);
      });
    }

    it('should refuser un fichier .exe', async () => {
      const reponse = await creer(champsValides(), [pdf({ nomOrigine: 'virus.exe', typeMime: 'application/octet-stream' })]);
      assert.equal(reponse.statusCode, 400);
      assert.equal(reponse.json().details.champ, 'extension');
    });
  });

  describe('PUT et DELETE /api/:budget/depenses/:id', () => {
    it('should modifier le montant et déplacer le justificatif quand l’année change', async () => {
      const { _id } = (await creer(champsValides(), [pdf()])).json();
      const reponse = await envoyer('PUT', `/api/${cas.prefixe}/depenses/${_id}`, { annee: '2027', montant: '9000' });
      assert.equal(reponse.statusCode, 200, reponse.body);
      assert.equal(reponse.json().annee, '2027');
      assert.equal(reponse.json().montant, 9000);
      assert.deepEqual(await listerFichiers(dossier), [`2027/${_id}-Facture.pdf`]);
    });

    it('should remplacer le justificatif et mettre l’ancien au rebut', async () => {
      const { _id } = (await creer(champsValides(), [pdf()])).json();
      const reponse = await envoyer('PUT', `/api/${cas.prefixe}/depenses/${_id}`, {}, [pdf({ nomOrigine: 'Nouvelle.pdf' })]);
      assert.equal(reponse.statusCode, 200);
      assert.equal(reponse.json().document.nomOrigine, 'Nouvelle.pdf');
      assert.ok((await listerFichiers(dossier)).some((f) => f.includes('/supprimes/')));
    });

    it('should supprimer la dépense et mettre son justificatif au rebut', async () => {
      const { _id } = (await creer(champsValides(), [pdf()])).json();
      const reponse = await app.inject({ method: 'DELETE', url: `/api/${cas.prefixe}/depenses/${_id}`, headers: { cookie } });
      assert.equal(reponse.statusCode, 204);
      assert.equal(await db.collection(cas.collection).countDocuments(), 0);
      const fichiers = await listerFichiers(dossier);
      assert.equal(fichiers.length, 1);
      assert.ok(fichiers[0].includes('/supprimes/'));
    });

    it('should rendre 404 pour une dépense inconnue', async () => {
      const reponse = await envoyer('PUT', `/api/${cas.prefixe}/depenses/6b0dcce3b137a5b0a5ee0000`, { montant: '100' });
      assert.equal(reponse.statusCode, 404);
      assert.equal(reponse.json().message, cas.introuvable);
    });
  });

  describe('GET /api/:budget/depenses/:id/document', () => {
    it('should afficher le justificatif dans la page avec ?apercu=1', async () => {
      const avec = (await creer(champsValides(), [pdf()])).json();
      const reponse = await app.inject({ method: 'GET', url: `/api/${cas.prefixe}/depenses/${avec._id}/document?apercu=1`, headers: { cookie } });
      assert.equal(reponse.statusCode, 200);
      assert.equal(reponse.headers['content-disposition'], "inline; filename*=UTF-8''Facture.pdf");
      assert.equal(reponse.headers['content-type'], 'application/pdf');
    });

    it('should servir le justificatif, et 404 sans justificatif', async () => {
      const avec = (await creer(champsValides(), [pdf()])).json();
      const reponse = await app.inject({ method: 'GET', url: `/api/${cas.prefixe}/depenses/${avec._id}/document`, headers: { cookie } });
      assert.equal(reponse.statusCode, 200);
      assert.equal(reponse.body, '%PDF-1.4 contenu');
      const sans = (await creer()).json();
      const absent = await app.inject({ method: 'GET', url: `/api/${cas.prefixe}/depenses/${sans._id}/document`, headers: { cookie } });
      assert.equal(absent.statusCode, 404);
      assert.equal(absent.json().message, 'Cette dépense n’a pas de justificatif.');
    });
  });

  it('should refuser un professeur connecté (403) sur toutes les routes', async () => {
    const { _id } = (await creer()).json();
    await creerProfesseurAvecCompte(db);
    const cookieProfesseur = await connexion(app, 'anne.durand');
    const appels = [
      app.inject({ method: 'GET', url: `/api/${cas.prefixe}`, headers: { cookie: cookieProfesseur } }),
      envoyer('POST', `/api/${cas.prefixe}/depenses`, champsValides(), [], cookieProfesseur),
      envoyer('PUT', `/api/${cas.prefixe}/depenses/${_id}`, { montant: '1' }, [], cookieProfesseur),
      app.inject({ method: 'DELETE', url: `/api/${cas.prefixe}/depenses/${_id}`, headers: { cookie: cookieProfesseur } }),
      app.inject({ method: 'GET', url: `/api/${cas.prefixe}/depenses/${_id}/document`, headers: { cookie: cookieProfesseur } }),
    ];
    for (const reponse of await Promise.all(appels)) assert.equal(reponse.statusCode, 403, reponse.body);
  });

  it('should garder ses dépenses à part de l’autre budget, jusque dans les adresses', async () => {
    const autre = BUDGETS.find((b) => b !== cas);
    const { _id } = (await creer()).json();
    assert.deepEqual((await lire(`/api/${autre.prefixe}`)).depenses, []);
    assert.equal(await db.collection(autre.collection).countDocuments(), 0);
    const ailleurs = await app.inject({ method: 'DELETE', url: `/api/${autre.prefixe}/depenses/${_id}`, headers: { cookie } });
    assert.equal(ailleurs.statusCode, 404);
    assert.equal(await db.collection(cas.collection).countDocuments(), 1);
  });

  it('should calculer le même budget pour une fiche créée avant le taux extra-scolaire', async () => {
    await db.collection('annees').updateOne({ _id: '2026' }, { $unset: { tauxExtraScolaire: '' } });
    assert.equal((await lire()).budget, cas.budget);
  });

  it('should laisser la synthèse et la fiche de l’année inchangées', async () => {
    const synthese = async () => (await app.inject({ method: 'GET', url: '/api/synthese?annee=2026', headers: { cookie } })).json();
    const fiche = async () => (await app.inject({ method: 'GET', url: '/api/annees/2026', headers: { cookie } })).json();
    const avant = [await synthese(), await fiche()];
    assert.equal((await creer(champsValides({ montant: '50000' }))).statusCode, 201);
    assert.deepEqual([await synthese(), await fiche()], avant);
  });
});
