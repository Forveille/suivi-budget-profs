import { describe, it, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { avantChaque, apresTout } from '../aide/base.js';
import { creerApplication, connexion, creerAdministrateur, creerProfesseurAvecCompte } from '../aide/application.js';
import { corpsMultipart, creerDossierTemporaire, supprimerDossierTemporaire, listerFichiers } from '../aide/multipart.js';
import { TAILLE_MAX_OCTETS } from '../../src/domaine/fichiers.js';

describe('routes dépenses', () => {
  let db;
  let app;
  let dossier;
  let cookie;
  let professeur;

  beforeEach(async () => {
    db = await avantChaque();
    dossier = await creerDossierTemporaire();
    app = creerApplication(db, { dossierDocuments: dossier });
    const admin = await creerAdministrateur(db);
    cookie = await connexion(app, admin.identifiant, admin.motDePasse);
    ({ professeur } = await creerProfesseurAvecCompte(db));
  });
  afterEach(async () => {
    await app.close();
    await supprimerDossierTemporaire(dossier);
  });
  after(apresTout);

  const champsValides = (extra = {}) => ({
    professeurId: professeur._id, annee: '2026', date: '2026-09-14', libelle: 'Manuels de physique', montant: '12345', ...extra,
  });
  const pdf = (extra = {}) => ({ nomOrigine: 'Facture Été.pdf', typeMime: 'application/pdf', contenu: '%PDF-1.4 contenu', ...extra });
  const envoyer = (method, url, champs, fichiers = []) => {
    const { payload, headers } = corpsMultipart(champs, fichiers);
    return app.inject({ method, url, payload, headers: { ...headers, cookie } });
  };
  const creer = (champs = champsValides(), fichiers = [pdf()]) => envoyer('POST', '/api/depenses', champs, fichiers);
  const enBase = () => db.collection('depenses').find({}).toArray();

  describe('POST /api/depenses', () => {
    it('crée la dépense avec son justificatif', async () => {
      const reponse = await creer();
      assert.equal(reponse.statusCode, 201);
      const corps = reponse.json();
      assert.equal(corps.montant, 12345);
      assert.equal(corps.libelle, 'Manuels de physique');
      assert.equal(corps.professeurId, professeur._id);
      assert.equal(corps.annee, '2026');
      assert.equal(corps.date, '2026-09-14');
      assert.deepEqual(corps.document, { nomOrigine: 'Facture Été.pdf', taille: 16, typeMime: 'application/pdf' });
      assert.equal(JSON.stringify(corps).includes('cheminRelatif'), false, 'le chemin disque ne sort pas de l’API');

      const [stockee] = await enBase();
      assert.equal(String(stockee._id), corps._id);
      assert.equal(stockee.document.cheminRelatif, `2026/${corps._id}-Facture-Ete.pdf`);
      assert.equal(await readFile(path.join(dossier, stockee.document.cheminRelatif), 'utf8'), '%PDF-1.4 contenu');
      assert.deepEqual(await listerFichiers(dossier), [stockee.document.cheminRelatif]);
    });

    it('accepte une dépense sans justificatif', async () => {
      const reponse = await creer(champsValides(), []);
      assert.equal(reponse.statusCode, 201);
      assert.equal(reponse.json().document, null);
      assert.equal((await enBase())[0].document, null);
      assert.deepEqual(await listerFichiers(dossier), []);
    });

    it('impute sur l’année envoyée, pas sur la date de la facture', async () => {
      const reponse = await creer(champsValides({ date: '2026-06-15', annee: '2026' }), []);
      assert.equal(reponse.statusCode, 201);
      assert.equal(reponse.json().annee, '2026');
      assert.equal(reponse.json().date, '2026-06-15');
    });

    it('accepte un professeur sans dotation sur l’année', async () => {
      assert.equal(await db.collection('dotations').countDocuments(), 0);
      assert.equal((await creer()).statusCode, 201);
    });

    it('refuse une extension non autorisée et ne laisse aucun fichier', async () => {
      const reponse = await creer(champsValides(), [pdf({ nomOrigine: 'virus.exe' })]);
      assert.equal(reponse.statusCode, 400);
      assert.equal(reponse.json().details.champ, 'extension');
      assert.deepEqual(await enBase(), []);
      assert.deepEqual(await listerFichiers(dossier), []);
    });

    it('refuse un fichier de plus de 10 Mo en 400 lisible, sans rien laisser', async () => {
      const trop = Buffer.alloc(TAILLE_MAX_OCTETS + 1, 'a');
      const reponse = await creer(champsValides(), [pdf({ contenu: trop })]);
      assert.equal(reponse.statusCode, 400);
      assert.match(reponse.json().message, /10 Mo/);
      assert.equal(reponse.json().details.champ, 'taille');
      assert.deepEqual(await enBase(), []);
      assert.deepEqual(await listerFichiers(dossier), []);
    });

    it('accepte un fichier de exactement 10 Mo', async () => {
      const limite = Buffer.alloc(TAILLE_MAX_OCTETS, 'a');
      const reponse = await creer(champsValides(), [pdf({ contenu: limite })]);
      assert.equal(reponse.statusCode, 201);
      assert.equal(reponse.json().document.taille, TAILLE_MAX_OCTETS);
    });

    it('refuse un libellé vide ou un montant nul, négatif, décimal ou non numérique', async () => {
      const refus = [
        [{ libelle: '' }, 'libelle'],
        [{ libelle: '   ' }, 'libelle'],
        [{ montant: '0' }, 'montant'],
        [{ montant: '-500' }, 'montant'],
        [{ montant: '12.50' }, 'montant'],
        [{ montant: '1e3' }, 'montant'],
        [{ montant: '12,5' }, 'montant'],
        [{ montant: '' }, 'montant'],
        [{ montant: '9007199254740993' }, 'montant'],
        [{ montant: 'beaucoup' }, 'montant'],
      ];
      for (const [extra, champ] of refus) {
        const reponse = await creer(champsValides(extra), [pdf()]);
        assert.equal(reponse.statusCode, 400, JSON.stringify(extra));
        assert.equal(reponse.json().details.champ, champ, JSON.stringify(extra));
      }
      assert.deepEqual(await enBase(), []);
      assert.deepEqual(await listerFichiers(dossier), [], 'un rejet ne laisse aucun fichier');
    });

    it('refuse un champ manquant, une année mal formée, une date invalide ou un professeur inconnu', async () => {
      const refus = [
        [{ professeurId: undefined }, 'professeurId'],
        [{ professeurId: '665f1c2e8a1b2c3d4e5f6a7b' }, 'professeurId'],
        [{ professeurId: 'pas-un-identifiant' }, 'professeurId'],
        [{ annee: undefined }, 'annee'],
        [{ annee: '2026-2027' }, 'annee'],
        [{ annee: '../..' }, 'annee'],
        [{ date: undefined }, 'date'],
        [{ date: '14/09/2026' }, 'date'],
        [{ date: '2026-02-30' }, 'date'],
        [{ date: '2026-09-14T10:00:00Z' }, 'date'],
      ];
      for (const [extra, champ] of refus) {
        const champs = Object.fromEntries(Object.entries(champsValides(extra)).filter(([, valeur]) => valeur !== undefined));
        const reponse = await creer(champs, [pdf()]);
        assert.equal(reponse.statusCode, 400, JSON.stringify(extra));
        assert.equal(reponse.json().details.champ, champ, JSON.stringify(extra));
      }
      assert.deepEqual(await listerFichiers(dossier), []);
    });

    it('refuse une requête qui n’est pas multipart, et un fichier sous un autre nom de champ', async () => {
      const json = await app.inject({ method: 'POST', url: '/api/depenses', payload: champsValides(), headers: { cookie } });
      assert.equal(json.statusCode, 400);
      assert.deepEqual(Object.keys(json.json()).sort(), ['details', 'message']);

      const autre = await creer(champsValides(), [pdf({ nom: 'piece' })]);
      assert.equal(autre.statusCode, 400);
      assert.deepEqual(await listerFichiers(dossier), []);
    });

    it('met le fichier au rebut si l’insertion en base échoue', async () => {
      // Un index unique sur le libellé fait échouer l'insertion une fois le fichier écrit.
      const collection = db.collection('depenses');
      await collection.createIndex({ libelle: 1 }, { unique: true, name: 'libelle_unique_test' });
      try {
        await collection.insertOne({ libelle: 'Manuels de physique', professeurId: 'x', annee: '2026', montant: 1, document: null });
        const reponse = await creer();
        assert.equal(reponse.statusCode, 500);
        const fichiers = await listerFichiers(dossier);
        assert.equal(fichiers.length, 1, 'le justificatif n’est pas perdu');
        assert.ok(fichiers[0].startsWith('2026/supprimes/'), fichiers[0]);
        assert.equal(await collection.countDocuments(), 1);
      } finally {
        await collection.dropIndex('libelle_unique_test');
      }
    });
  });

  describe('GET /api/depenses', () => {
    it('liste par année et par professeur, sans exposer le chemin disque', async () => {
      const autre = (await creerProfesseurAvecCompte(db, { nom: 'Martin', prenom: 'Luc' })).professeur;
      await creer(champsValides({ libelle: 'A' }));
      await creer(champsValides({ libelle: 'B', annee: '2025' }), []);
      await creer(champsValides({ libelle: 'C', professeurId: autre._id }), []);

      const parAnnee = await app.inject({ method: 'GET', url: '/api/depenses?annee=2026', headers: { cookie } });
      assert.deepEqual(parAnnee.json().map((d) => d.libelle), ['A', 'C']);

      const parProf = await app.inject({ method: 'GET', url: `/api/depenses?annee=2026&professeurId=${professeur._id}`, headers: { cookie } });
      assert.deepEqual(parProf.json().map((d) => d.libelle), ['A']);
      assert.equal(parProf.body.includes('cheminRelatif'), false);
    });

    it('sans annee, ne rend que les dépenses de l’année courante, comme les dotations', async () => {
      await db.collection('parametres').updateOne({ _id: 'config' }, { $set: { anneeCourante: '2026' } }, { upsert: true });
      await creer(champsValides({ libelle: 'Courante' }), []);
      await creer(champsValides({ libelle: 'Ancienne', annee: '2025' }), []);
      const reponse = await app.inject({ method: 'GET', url: '/api/depenses', headers: { cookie } });
      assert.equal(reponse.statusCode, 200);
      assert.deepEqual(reponse.json().map((d) => d.libelle), ['Courante']);
    });

    it('sans annee et sans paramètre en base, rend une liste vide plutôt qu’une erreur', async () => {
      await creer(champsValides(), []);
      const reponse = await app.inject({ method: 'GET', url: '/api/depenses', headers: { cookie } });
      assert.equal(reponse.statusCode, 200);
      assert.deepEqual(reponse.json(), []);
    });

    it('refuse une année mal formée', async () => {
      for (const annee of ['2026-2027', '', '../x']) {
        const reponse = await app.inject({ method: 'GET', url: `/api/depenses?annee=${annee}`, headers: { cookie } });
        assert.equal(reponse.statusCode, 400, annee);
        assert.equal(reponse.json().details.champ, 'annee');
      }
    });
  });

  describe('PUT /api/depenses/:id', () => {
    const creerAvecDocument = async () => (await creer()).json();

    it('modifie les champs sans toucher au justificatif quand aucun fichier n’est envoyé', async () => {
      const cree = await creerAvecDocument();
      const reponse = await envoyer('PUT', `/api/depenses/${cree._id}`, { libelle: 'Livres', montant: '500' });
      assert.equal(reponse.statusCode, 200);
      assert.equal(reponse.json().libelle, 'Livres');
      assert.equal(reponse.json().montant, 500);
      assert.equal(reponse.json().date, '2026-09-14');
      assert.deepEqual(reponse.json().document, cree.document);
      assert.deepEqual(await listerFichiers(dossier), [`2026/${cree._id}-Facture-Ete.pdf`]);
    });

    it('remplaçant le justificatif met l’ancien au rebut', async () => {
      const cree = await creerAvecDocument();
      const reponse = await envoyer('PUT', `/api/depenses/${cree._id}`, {}, [pdf({ nomOrigine: 'Facture corrigée.pdf', contenu: 'nouveau contenu' })]);
      assert.equal(reponse.statusCode, 200);
      assert.equal(reponse.json().document.nomOrigine, 'Facture corrigée.pdf');

      const fichiers = await listerFichiers(dossier);
      assert.equal(fichiers.length, 2);
      const rebut = fichiers.find((f) => f.includes('/supprimes/'));
      assert.ok(rebut, `aucun fichier au rebut : ${fichiers.join(', ')}`);
      assert.equal(await readFile(path.join(dossier, rebut), 'utf8'), '%PDF-1.4 contenu');
      const [stockee] = await enBase();
      assert.equal(await readFile(path.join(dossier, stockee.document.cheminRelatif), 'utf8'), 'nouveau contenu');
    });

    it('remplaçant par un fichier de même nom, l’ancien n’est pas écrasé', async () => {
      const cree = await creerAvecDocument();
      const reponse = await envoyer('PUT', `/api/depenses/${cree._id}`, {}, [pdf({ contenu: 'second' })]);
      assert.equal(reponse.statusCode, 200);
      const contenus = await Promise.all((await listerFichiers(dossier)).map((f) => readFile(path.join(dossier, f), 'utf8')));
      assert.deepEqual(contenus.sort(), ['%PDF-1.4 contenu', 'second']);
    });

    it('ajoute un justificatif à une dépense qui n’en avait pas', async () => {
      const cree = (await creer(champsValides(), [])).json();
      const reponse = await envoyer('PUT', `/api/depenses/${cree._id}`, {}, [pdf()]);
      assert.equal(reponse.statusCode, 200);
      assert.equal(reponse.json().document.nomOrigine, 'Facture Été.pdf');
      assert.equal((await listerFichiers(dossier)).length, 1);
    });

    it('changeant l’année déplace le fichier', async () => {
      const cree = await creerAvecDocument();
      const reponse = await envoyer('PUT', `/api/depenses/${cree._id}`, { annee: '2027' });
      assert.equal(reponse.statusCode, 200);
      assert.equal(reponse.json().annee, '2027');
      const [stockee] = await enBase();
      assert.equal(stockee.document.cheminRelatif, `2027/${cree._id}-Facture-Ete.pdf`);
      assert.deepEqual(await listerFichiers(dossier), [stockee.document.cheminRelatif]);
    });

    it('changeant l’année et le justificatif range le nouveau dans la nouvelle année', async () => {
      const cree = await creerAvecDocument();
      const reponse = await envoyer('PUT', `/api/depenses/${cree._id}`, { annee: '2027' }, [pdf({ nomOrigine: 'Autre.pdf' })]);
      assert.equal(reponse.statusCode, 200);
      const fichiers = await listerFichiers(dossier);
      assert.equal(fichiers.length, 2);
      assert.ok(fichiers.includes(`2027/${cree._id}-Autre.pdf`));
      assert.ok(fichiers.some((f) => f.startsWith('2026/supprimes/')));
    });

    it('un rejet (montant invalide, fichier interdit) ne change rien, ni en base ni sur le disque', async () => {
      const cree = await creerAvecDocument();
      const avant = await listerFichiers(dossier);
      const refus = [
        await envoyer('PUT', `/api/depenses/${cree._id}`, { montant: '0' }, [pdf({ nomOrigine: 'a.pdf' })]),
        await envoyer('PUT', `/api/depenses/${cree._id}`, { annee: '2027' }, [pdf({ nomOrigine: 'a.exe' })]),
      ];
      assert.deepEqual(refus.map((r) => r.statusCode), [400, 400]);
      assert.deepEqual(await listerFichiers(dossier), avant);
      const [stockee] = await enBase();
      assert.equal(stockee.montant, 12345);
      assert.equal(stockee.annee, '2026');
    });

    it('rend 404 pour une dépense inconnue ou un identifiant mal formé', async () => {
      for (const id of ['665f1c2e8a1b2c3d4e5f6a7b', 'mal-forme']) {
        const reponse = await envoyer('PUT', `/api/depenses/${id}`, { libelle: 'x' });
        assert.equal(reponse.statusCode, 404, id);
      }
    });
  });

  describe('DELETE /api/depenses/:id', () => {
    it('supprime la dépense et met son fichier au rebut', async () => {
      const cree = (await creer()).json();
      const reponse = await app.inject({ method: 'DELETE', url: `/api/depenses/${cree._id}`, headers: { cookie } });
      assert.equal(reponse.statusCode, 204);
      assert.deepEqual(await enBase(), []);
      const fichiers = await listerFichiers(dossier);
      assert.equal(fichiers.length, 1, 'le justificatif survit');
      assert.match(fichiers[0], /^2026\/supprimes\//);
      assert.equal(await readFile(path.join(dossier, fichiers[0]), 'utf8'), '%PDF-1.4 contenu');
      const liste = await app.inject({ method: 'GET', url: '/api/depenses', headers: { cookie } });
      assert.deepEqual(liste.json(), []);
    });

    it('supprime une dépense sans justificatif', async () => {
      const cree = (await creer(champsValides(), [])).json();
      const reponse = await app.inject({ method: 'DELETE', url: `/api/depenses/${cree._id}`, headers: { cookie } });
      assert.equal(reponse.statusCode, 204);
      assert.deepEqual(await enBase(), []);
    });

    it('rend 404 pour une dépense inconnue', async () => {
      for (const id of ['665f1c2e8a1b2c3d4e5f6a7b', 'mal-forme']) {
        const reponse = await app.inject({ method: 'DELETE', url: `/api/depenses/${id}`, headers: { cookie } });
        assert.equal(reponse.statusCode, 404, id);
      }
    });
  });

  describe('GET /api/depenses/:id/document', () => {
    it('restitue le nom d’origine accentué et le contenu', async () => {
      const cree = (await creer()).json();
      const reponse = await app.inject({ method: 'GET', url: `/api/depenses/${cree._id}/document`, headers: { cookie } });
      assert.equal(reponse.statusCode, 200);
      assert.equal(reponse.headers['content-disposition'], "attachment; filename*=UTF-8''Facture%20%C3%89t%C3%A9.pdf");
      assert.equal(reponse.headers['content-type'], 'application/pdf');
      assert.equal(reponse.headers['content-length'], '16');
      assert.equal(reponse.body, '%PDF-1.4 contenu');
    });

    it('?apercu=1 affiche un PDF ou une image dans la page, avec le type tiré de l’extension', async () => {
      const voir = async (fichier) => {
        const cree = (await creer(champsValides(), [fichier])).json();
        return app.inject({ method: 'GET', url: `/api/depenses/${cree._id}/document?apercu=1`, headers: { cookie } });
      };
      const pdfVu = await voir(pdf());
      assert.equal(pdfVu.statusCode, 200);
      assert.equal(pdfVu.headers['content-disposition'], "inline; filename*=UTF-8''Facture%20%C3%89t%C3%A9.pdf");
      assert.equal(pdfVu.headers['content-type'], 'application/pdf');
      // Le type déclaré par le navigateur à l'envoi n'est pas cru : c'est l'extension qui décide.
      const image = await voir(pdf({ nomOrigine: 'ticket.png', typeMime: 'text/html', contenu: 'PNG' }));
      assert.equal(image.headers['content-disposition'], "inline; filename*=UTF-8''ticket.png");
      assert.equal(image.headers['content-type'], 'image/png');
      assert.equal(image.headers['x-content-type-options'], 'nosniff');
    });

    it('?apercu=1 laisse un fichier Word ou Excel en téléchargement', async () => {
      const cree = (await creer(champsValides(), [pdf({ nomOrigine: 'devis.docx', typeMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })])).json();
      const reponse = await app.inject({ method: 'GET', url: `/api/depenses/${cree._id}/document?apercu=1`, headers: { cookie } });
      assert.equal(reponse.headers['content-disposition'], "attachment; filename*=UTF-8''devis.docx");
    });

    it('échappe les apostrophes et parenthèses du nom dans l’en-tête', async () => {
      const cree = (await creer(champsValides(), [pdf({ nomOrigine: "L'été (copie).pdf" })])).json();
      const reponse = await app.inject({ method: 'GET', url: `/api/depenses/${cree._id}/document`, headers: { cookie } });
      assert.equal(reponse.headers['content-disposition'], "attachment; filename*=UTF-8''L%27%C3%A9t%C3%A9%20%28copie%29.pdf");
    });

    it('sur une dépense sans justificatif rend 404', async () => {
      const cree = (await creer(champsValides(), [])).json();
      const reponse = await app.inject({ method: 'GET', url: `/api/depenses/${cree._id}/document`, headers: { cookie } });
      assert.equal(reponse.statusCode, 404);
      assert.deepEqual(Object.keys(reponse.json()).sort(), ['details', 'message']);
    });

    it('rend 404 pour une dépense inconnue et 404 si le fichier a disparu du disque', async () => {
      const inconnue = await app.inject({ method: 'GET', url: '/api/depenses/665f1c2e8a1b2c3d4e5f6a7b/document', headers: { cookie } });
      assert.equal(inconnue.statusCode, 404);

      const cree = (await creer()).json();
      const [stockee] = await enBase();
      await db.collection('depenses').updateOne({ _id: stockee._id }, { $set: { 'document.cheminRelatif': '2026/absent.pdf' } });
      const perdu = await app.inject({ method: 'GET', url: `/api/depenses/${cree._id}/document`, headers: { cookie } });
      assert.equal(perdu.statusCode, 404);
    });

    it('ne sert jamais un chemin sorti de la base vers l’extérieur du dossier', async () => {
      const cree = (await creer()).json();
      const [stockee] = await enBase();
      await db.collection('depenses').updateOne({ _id: stockee._id }, { $set: { 'document.cheminRelatif': '../../secret.pdf' } });
      const reponse = await app.inject({ method: 'GET', url: `/api/depenses/${cree._id}/document`, headers: { cookie } });
      assert.equal(reponse.statusCode, 500);
      assert.equal(reponse.body.includes('secret'), false);
    });
  });
});
