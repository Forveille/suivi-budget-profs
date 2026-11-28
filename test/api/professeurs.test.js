import { describe, it, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { avantChaque, apresTout } from '../aide/base.js';
import { creerApplication, connexion, creerAdministrateur, creerProfesseurAvecCompte, MOT_DE_PASSE_VALIDE } from '../aide/application.js';
import { LONGUEUR_MINIMALE_MOT_DE_PASSE, verifierMotDePasse } from '../../src/domaine/authentification.js';
import { genererMotDePasseInitial } from '../../src/routes/professeurs.js';

describe('mot de passe initial', () => {
  it('n’utilise jamais de caractère confondable (I, L, O, i, l, o, 0, 1) sur de nombreux tirages', () => {
    for (let tirage = 0; tirage < 500; tirage += 1) {
      const motDePasse = genererMotDePasseInitial();
      assert.ok(motDePasse.length >= LONGUEUR_MINIMALE_MOT_DE_PASSE, 'longueur suffisante');
      assert.match(motDePasse, /^[A-HJKMNP-Za-hjkmnp-z2-9]+$/, `tirage ${tirage} : ${motDePasse}`);
    }
  });
});

describe('routes professeurs et comptes', () => {
  let db;
  let app;
  let cookie;

  beforeEach(async () => {
    db = await avantChaque();
    app = creerApplication(db);
    const admin = await creerAdministrateur(db);
    cookie = await connexion(app, admin.identifiant, admin.motDePasse);
  });
  afterEach(async () => {
    await app.close();
  });
  after(apresTout);

  const appeler = (method, url, payload, entete = cookie) => app.inject({ method, url, payload, headers: { cookie: entete } });
  const creerProfesseur = async (payload = { nom: 'Martin', prenom: 'Léa' }) => (await appeler('POST', '/api/professeurs', payload)).json();
  const moi = (entete) => app.inject({ method: 'GET', url: '/api/moi', headers: { cookie: entete } });

  it('POST /api/professeurs crée un professeur', async () => {
    const reponse = await appeler('POST', '/api/professeurs', { nom: '  Martin ', prenom: 'Léa' });
    assert.equal(reponse.statusCode, 201);
    const corps = reponse.json();
    assert.equal(corps.nom, 'Martin');
    assert.equal(corps.prenom, 'Léa');
    assert.equal(corps.actif, true);
    assert.equal(corps.compte, null);
    assert.equal(await db.collection('professeurs').countDocuments({ nom: 'Martin', actif: true }), 1);
  });

  it('POST /api/professeurs refuse un nom vide, absent ou non textuel', async () => {
    for (const nom of ['   ', undefined, 42]) {
      const reponse = await appeler('POST', '/api/professeurs', { nom, prenom: 'Léa' });
      assert.equal(reponse.statusCode, 400, `nom=${String(nom)}`);
      assert.equal(reponse.json().details.champ, 'nom');
    }
    const sansPrenom = await appeler('POST', '/api/professeurs', { nom: 'Martin', prenom: ' ' });
    assert.equal(sansPrenom.statusCode, 400);
    assert.equal(sansPrenom.json().details.champ, 'prenom');
    assert.equal(await db.collection('professeurs').countDocuments(), 0);
  });

  it('GET /api/professeurs?actifs=true exclut les désactivés', async () => {
    const { _id } = await creerProfesseur({ nom: 'Ancien', prenom: 'Paul' });
    await creerProfesseur({ nom: 'Actif', prenom: 'Zoé' });
    await appeler('PUT', `/api/professeurs/${_id}`, { actif: false });
    const tous = (await appeler('GET', '/api/professeurs')).json();
    const actifs = (await appeler('GET', '/api/professeurs?actifs=true')).json();
    assert.equal(tous.length, 2);
    assert.deepEqual(actifs.map((p) => p.nom), ['Actif']);
  });

  it('GET /api/professeurs indique pour chacun s’il a un compte, sans jamais exposer d’empreinte', async () => {
    await creerProfesseurAvecCompte(db, { nom: 'Durand', prenom: 'Anne' });
    await creerProfesseur({ nom: 'Zorro', prenom: 'Luc' });
    const reponse = await appeler('GET', '/api/professeurs');
    const [avec, sans] = reponse.json();
    assert.deepEqual(avec.compte, { identifiant: 'anne.durand', actif: true, doitChangerMotDePasse: false });
    assert.equal(sans.compte, null);
    assert.doesNotMatch(reponse.body, /motDePasseHache|"sel"/);
  });

  it('PUT /api/professeurs/:id renomme le professeur et valide les champs', async () => {
    const { _id } = await creerProfesseur();
    const reponse = await appeler('PUT', `/api/professeurs/${_id}`, { nom: 'Dupont', prenom: 'Léa-Rose' });
    assert.equal(reponse.statusCode, 200);
    assert.equal(reponse.json().nom, 'Dupont');
    const refus = await appeler('PUT', `/api/professeurs/${_id}`, { nom: '' });
    assert.equal(refus.statusCode, 400);
    assert.equal(refus.json().details.champ, 'nom');
    const refusActif = await appeler('PUT', `/api/professeurs/${_id}`, { actif: 'non' });
    assert.equal(refusActif.statusCode, 400);
  });

  it('PUT /api/professeurs/:id sur un identifiant inconnu rend 404', async () => {
    for (const id of ['aaaaaaaaaaaaaaaaaaaaaaaa', 'pas-un-identifiant']) {
      const reponse = await appeler('PUT', `/api/professeurs/${id}`, { nom: 'X' });
      assert.equal(reponse.statusCode, 404, id);
    }
  });

  it('POST /api/professeurs/:id/compte crée le compte et rend le mot de passe initial une seule fois', async () => {
    const { _id } = await creerProfesseur();
    const reponse = await appeler('POST', `/api/professeurs/${_id}/compte`);
    assert.equal(reponse.statusCode, 201);
    assert.equal(reponse.headers['cache-control'], 'no-store', 'le secret ne doit pas être mis en cache');
    const { identifiant, motDePasseInitial } = reponse.json();
    assert.equal(identifiant, 'lea.martin');
    assert.ok(motDePasseInitial.length >= LONGUEUR_MINIMALE_MOT_DE_PASSE);
    assert.match(motDePasseInitial, /^[A-HJKMNP-Za-hjkmnp-z2-9]+$/, 'alphabet lisible, sans caractères ambigus');

    const compte = await db.collection('comptes').findOne({ identifiant });
    assert.ok(await verifierMotDePasse(motDePasseInitial, compte.motDePasseHache, compte.sel));
    assert.equal(JSON.stringify(compte).includes(motDePasseInitial), false, 'jamais stocké en clair');

    const lecture = await appeler('GET', '/api/professeurs');
    assert.equal(lecture.body.includes(motDePasseInitial), false);
    assert.deepEqual(lecture.json()[0].compte, { identifiant, actif: true, doitChangerMotDePasse: true });
    assert.ok(await connexion(app, identifiant, motDePasseInitial), 'le mot de passe rendu permet de se connecter');
  });

  it('le compte créé a doitChangerMotDePasse à vrai et le rôle professeur, lié au professeur', async () => {
    const { _id } = await creerProfesseur();
    const { identifiant } = (await appeler('POST', `/api/professeurs/${_id}/compte`)).json();
    const compte = await db.collection('comptes').findOne({ identifiant });
    assert.equal(compte.role, 'professeur');
    assert.equal(compte.doitChangerMotDePasse, true);
    assert.equal(compte.actif, true);
    assert.equal(compte.professeurId, _id);
  });

  it('POST /api/professeurs/:id/compte accepte un identifiant fourni, normalisé, et refuse un identifiant invalide', async () => {
    const { _id } = await creerProfesseur();
    for (const identifiant of ['', '  ', 12]) {
      const refus = await appeler('POST', `/api/professeurs/${_id}/compte`, { identifiant });
      assert.equal(refus.statusCode, 400, String(identifiant));
    }
    const reponse = await appeler('POST', `/api/professeurs/${_id}/compte`, { identifiant: '  L.Martin ' });
    assert.equal(reponse.statusCode, 201);
    assert.equal(reponse.json().identifiant, 'l.martin');
  });

  it('POST /api/professeurs/:id/compte refuse un identifiant déjà pris', async () => {
    await creerProfesseurAvecCompte(db, { nom: 'Martin', prenom: 'Léa' });
    const { _id } = await creerProfesseur({ nom: 'Martin', prenom: 'Léa' });
    const reponse = await appeler('POST', `/api/professeurs/${_id}/compte`);
    assert.equal(reponse.statusCode, 409);
    assert.equal(reponse.json().details.champ, 'identifiant');
  });

  it('POST /api/professeurs/:id/compte refuse un professeur qui a déjà un compte', async () => {
    const { _id } = await creerProfesseur();
    await appeler('POST', `/api/professeurs/${_id}/compte`);
    const reponse = await appeler('POST', `/api/professeurs/${_id}/compte`, { identifiant: 'autre.id' });
    assert.equal(reponse.statusCode, 409);
    assert.equal(await db.collection('comptes').countDocuments({ professeurId: _id }), 1);
  });

  it('POST /api/professeurs/:id/compte sur un professeur inconnu rend 404', async () => {
    const reponse = await appeler('POST', '/api/professeurs/aaaaaaaaaaaaaaaaaaaaaaaa/compte');
    assert.equal(reponse.statusCode, 404);
  });

  it('POST .../compte/mot-de-passe réinitialise, force le changement et coupe les sessions', async () => {
    const { professeur, identifiant } = await creerProfesseurAvecCompte(db);
    const cookieProf = await connexion(app, identifiant);
    const reponse = await appeler('POST', `/api/professeurs/${professeur._id}/compte/mot-de-passe`);
    assert.equal(reponse.headers['cache-control'], 'no-store', 'le secret ne doit pas être mis en cache');
    assert.equal(reponse.statusCode, 200);
    const { motDePasseInitial } = reponse.json();
    assert.ok(motDePasseInitial.length >= LONGUEUR_MINIMALE_MOT_DE_PASSE);
    const compte = await db.collection('comptes').findOne({ identifiant });
    assert.equal(compte.doitChangerMotDePasse, true);
    assert.equal(JSON.stringify(compte).includes(motDePasseInitial), false);
    assert.equal(await verifierMotDePasse(MOT_DE_PASSE_VALIDE, compte.motDePasseHache, compte.sel), false, 'ancien mot de passe invalide');
    assert.ok(await connexion(app, identifiant, motDePasseInitial));
    assert.equal((await moi(cookieProf)).statusCode, 401);
  });

  it('POST .../compte/mot-de-passe rend 404 sans compte', async () => {
    const { _id } = await creerProfesseur();
    const reponse = await appeler('POST', `/api/professeurs/${_id}/compte/mot-de-passe`);
    assert.equal(reponse.statusCode, 404);
  });

  it('désactiver un professeur désactive son compte et invalide ses sessions ; le réactiver rouvre le compte', async () => {
    const { professeur, identifiant } = await creerProfesseurAvecCompte(db);
    const cookieProf = await connexion(app, identifiant);
    assert.equal((await moi(cookieProf)).statusCode, 200);

    const reponse = await appeler('PUT', `/api/professeurs/${professeur._id}`, { actif: false });
    assert.equal(reponse.statusCode, 200);
    assert.equal(reponse.json().compte.actif, false);
    assert.equal((await moi(cookieProf)).statusCode, 401);
    assert.equal(await db.collection('sessions').countDocuments({ compteId: { $ne: null }, role: 'professeur' }), 0);
    const tentative = await app.inject({ method: 'POST', url: '/api/connexion', payload: { identifiant, motDePasse: MOT_DE_PASSE_VALIDE } });
    assert.notEqual(tentative.statusCode, 200);

    await appeler('PUT', `/api/professeurs/${professeur._id}`, { actif: true });
    assert.ok(await connexion(app, identifiant), 'même mot de passe après réactivation');
  });

  it('un professeur connecté ne peut appeler aucune de ces routes', async () => {
    const { professeur, identifiant } = await creerProfesseurAvecCompte(db);
    const cookieProf = await connexion(app, identifiant);
    assert.equal((await appeler('GET', '/api/professeurs', undefined, cookieProf)).statusCode, 403);
    assert.equal((await appeler('POST', `/api/professeurs/${professeur._id}/compte/mot-de-passe`, undefined, cookieProf)).statusCode, 403);
  });
});
