import { describe, it, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { avantChaque, apresTout } from '../aide/base.js';
import { creerApplication, connexion, creerAdministrateur, creerProfesseurAvecCompte, MOT_DE_PASSE_VALIDE } from '../aide/application.js';
import { DUREE_BLOCAGE_MINUTES, ECHECS_AVANT_BLOCAGE } from '../../src/domaine/authentification.js';
import { anneeScolairePour } from '../../src/domaine/annees.js';

const MESSAGE_ECHEC = 'Identifiant ou mot de passe incorrect.';
const NOUVEAU_MOT_DE_PASSE = 'nouveau-mot-de-passe';

const enteteCookie = (reponse) => {
  const entete = reponse.headers['set-cookie'];
  return Array.isArray(entete) ? entete[0] : entete;
};
const valeurCookie = (reponse) => enteteCookie(reponse).split(';')[0];

describe('authentification', () => {
  let db;
  let app;

  beforeEach(async () => {
    db = await avantChaque();
    app = creerApplication(db);
  });
  afterEach(async () => {
    await app.close();
  });
  after(apresTout);

  const tenter = (identifiant, motDePasse) => app.inject({ method: 'POST', url: '/api/connexion', payload: { identifiant, motDePasse } });

  it('POST /api/connexion pose un cookie HttpOnly et SameSite=Lax', async () => {
    await creerAdministrateur(db);
    const reponse = await tenter('gestion', MOT_DE_PASSE_VALIDE);
    assert.equal(reponse.statusCode, 200);
    const cookie = enteteCookie(reponse);
    assert.match(cookie, /^session=/);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.match(cookie, /Path=\//);
    assert.doesNotMatch(cookie, /Secure/i);

    const session = await db.collection('sessions').findOne({});
    const valeur = decodeURIComponent(valeurCookie(reponse));
    assert.ok(valeur.startsWith(`session=${session._id}.`), 'le cookie doit porter l’identifiant de session signé');
    assert.equal((session.expireLe.getTime() - session.creeLe.getTime()) / 3600000, 12);
  });

  it('COOKIE_SECURE ajoute l’attribut Secure au cookie de session', async () => {
    await creerAdministrateur(db);
    const appSecurisee = creerApplication(db, { cookieSecure: true });
    try {
      const reponse = await appSecurisee.inject({
        method: 'POST',
        url: '/api/connexion',
        payload: { identifiant: 'gestion', motDePasse: MOT_DE_PASSE_VALIDE },
      });
      assert.equal(reponse.statusCode, 200);
      assert.match(enteteCookie(reponse), /Secure/);
      assert.match(enteteCookie(reponse), /HttpOnly/i);
    } finally {
      await appSecurisee.close();
    }
  });

  it('POST /api/connexion rend le même message pour identifiant inconnu et mot de passe faux', async () => {
    await creerAdministrateur(db);
    const inconnu = await tenter('personne', MOT_DE_PASSE_VALIDE);
    const motDePasseFaux = await tenter('gestion', 'mauvais-mot-de-passe');
    assert.equal(inconnu.statusCode, 401);
    assert.equal(motDePasseFaux.statusCode, 401);
    assert.equal(inconnu.body, motDePasseFaux.body);
    assert.equal(inconnu.json().message, MESSAGE_ECHEC);
    assert.equal(enteteCookie(inconnu), undefined);
  });

  it('POST /api/connexion refuse un identifiant ou un mot de passe non chaîne en 400', async () => {
    await creerAdministrateur(db);
    const corpsRefuses = [
      { identifiant: { $ne: null }, motDePasse: MOT_DE_PASSE_VALIDE },
      { identifiant: 'gestion', motDePasse: { $ne: null } },
      {},
    ];
    for (const payload of corpsRefuses) {
      const reponse = await app.inject({ method: 'POST', url: '/api/connexion', payload });
      assert.equal(reponse.statusCode, 400, JSON.stringify(payload));
    }
  });

  it('cinq échecs consécutifs bloquent le compte quinze minutes', async () => {
    await creerAdministrateur(db);
    for (let essai = 0; essai < ECHECS_AVANT_BLOCAGE; essai += 1) {
      assert.equal((await tenter('gestion', 'mauvais-mot-de-passe')).statusCode, 401);
    }
    const compte = await db.collection('comptes').findOne({ identifiant: 'gestion' });
    assert.equal(compte.echecsConsecutifs, 0, 'le blocage réarme le compteur');
    const minutes = (compte.bloqueJusqua.getTime() - Date.now()) / 60000;
    assert.ok(minutes > DUREE_BLOCAGE_MINUTES - 1 && minutes <= DUREE_BLOCAGE_MINUTES, `blocage de ${minutes} minutes`);

    const avecLeBonMotDePasse = await tenter('gestion', MOT_DE_PASSE_VALIDE);
    assert.equal(avecLeBonMotDePasse.statusCode, 401);
    assert.equal(avecLeBonMotDePasse.json().message, MESSAGE_ECHEC);
    assert.equal(await db.collection('sessions').countDocuments({}), 0);
  });

  it('après l’expiration du blocage, la sixième faute de frappe ne rebloque pas le compte', async () => {
    await creerAdministrateur(db);
    for (let essai = 0; essai < ECHECS_AVANT_BLOCAGE; essai += 1) await tenter('gestion', 'mauvais-mot-de-passe');
    await db.collection('comptes').updateOne({ identifiant: 'gestion' }, { $set: { bloqueJusqua: new Date(Date.now() - 1000) } });

    assert.equal((await tenter('gestion', 'mauvais-mot-de-passe')).statusCode, 401);
    const compte = await db.collection('comptes').findOne({ identifiant: 'gestion' });
    assert.equal(compte.echecsConsecutifs, 1);
    assert.equal(compte.bloqueJusqua, null, 'un seul échec après expiration ne doit pas rebloquer');
    assert.equal((await tenter('gestion', MOT_DE_PASSE_VALIDE)).statusCode, 200, 'le bon mot de passe passe tout de suite');
  });

  it('une connexion réussie remet les échecs à zéro et horodate derniereConnexion', async () => {
    await creerAdministrateur(db);
    await tenter('gestion', 'mauvais-mot-de-passe');
    await tenter('gestion', 'mauvais-mot-de-passe');
    assert.equal((await db.collection('comptes').findOne({ identifiant: 'gestion' })).echecsConsecutifs, 2);

    const avant = Date.now();
    assert.equal((await tenter('gestion', MOT_DE_PASSE_VALIDE)).statusCode, 200);
    const compte = await db.collection('comptes').findOne({ identifiant: 'gestion' });
    assert.equal(compte.echecsConsecutifs, 0);
    assert.equal(compte.bloqueJusqua, null);
    assert.ok(compte.derniereConnexion instanceof Date && compte.derniereConnexion.getTime() >= avant);
  });

  it('GET /api/moi rend le profil, « Prénom Nom » pour un professeur et l’identifiant pour le gestionnaire', async () => {
    await creerAdministrateur(db);
    const { professeur } = await creerProfesseurAvecCompte(db, { nom: 'Durand', prenom: 'Anne' });

    const cookieAdministrateur = await connexion(app, 'gestion');
    const profilAdministrateur = await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie: cookieAdministrateur } });
    assert.equal(profilAdministrateur.statusCode, 200);
    assert.deepEqual(profilAdministrateur.json(), {
      identifiant: 'gestion',
      role: 'administrateur',
      professeurId: null,
      nomAffiche: 'gestion',
      doitChangerMotDePasse: false,
    });

    const cookieProfesseur = await connexion(app, 'anne.durand');
    const profilProfesseur = await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie: cookieProfesseur } });
    assert.deepEqual(profilProfesseur.json(), {
      identifiant: 'anne.durand',
      role: 'professeur',
      professeurId: professeur._id,
      nomAffiche: 'Anne Durand',
      doitChangerMotDePasse: false,
    });
  });

  it('POST /api/moi/mot-de-passe change le mot de passe et lève doitChangerMotDePasse', async () => {
    await creerProfesseurAvecCompte(db, { doitChangerMotDePasse: true });
    const premiereSession = await connexion(app, 'anne.durand');
    const autreSession = await connexion(app, 'anne.durand');
    assert.equal((await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie: premiereSession } })).json().doitChangerMotDePasse, true);

    const bloquee = await app.inject({ method: 'GET', url: '/api/mon-espace', headers: { cookie: premiereSession } });
    assert.equal(bloquee.statusCode, 403);
    assert.match(bloquee.json().message, /mot de passe/i);

    const reponse = await app.inject({
      method: 'POST',
      url: '/api/moi/mot-de-passe',
      headers: { cookie: premiereSession },
      payload: { motDePasseActuel: MOT_DE_PASSE_VALIDE, nouveauMotDePasse: NOUVEAU_MOT_DE_PASSE },
    });
    assert.equal(reponse.statusCode, 200);
    assert.equal(reponse.json().doitChangerMotDePasse, false);

    const nouveauCookie = valeurCookie(reponse);
    assert.equal((await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie: nouveauCookie } })).json().doitChangerMotDePasse, false);
    assert.equal((await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie: premiereSession } })).statusCode, 401);
    assert.equal((await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie: autreSession } })).statusCode, 401);

    assert.equal((await tenter('anne.durand', MOT_DE_PASSE_VALIDE)).statusCode, 401);
    assert.equal((await tenter('anne.durand', NOUVEAU_MOT_DE_PASSE)).statusCode, 200);
  });

  it('POST /api/moi/mot-de-passe refuse un mot de passe actuel faux', async () => {
    await creerAdministrateur(db);
    const cookie = await connexion(app, 'gestion');
    const reponse = await app.inject({
      method: 'POST',
      url: '/api/moi/mot-de-passe',
      headers: { cookie },
      payload: { motDePasseActuel: 'pas-le-bon-mot-de-passe', nouveauMotDePasse: NOUVEAU_MOT_DE_PASSE },
    });
    assert.equal(reponse.statusCode, 401);
    assert.equal((await tenter('gestion', MOT_DE_PASSE_VALIDE)).statusCode, 200);
    assert.equal((await tenter('gestion', NOUVEAU_MOT_DE_PASSE)).statusCode, 401);
  });

  it('POST /api/moi/mot-de-passe refuse un nouveau mot de passe trop court ou non chaîne', async () => {
    await creerAdministrateur(db);
    const cookie = await connexion(app, 'gestion');
    const appel = (payload) => app.inject({ method: 'POST', url: '/api/moi/mot-de-passe', headers: { cookie }, payload });
    assert.equal((await appel({ motDePasseActuel: MOT_DE_PASSE_VALIDE, nouveauMotDePasse: 'court' })).statusCode, 400);
    assert.equal((await appel({ motDePasseActuel: MOT_DE_PASSE_VALIDE, nouveauMotDePasse: { $ne: null } })).statusCode, 400);
    assert.equal((await tenter('gestion', MOT_DE_PASSE_VALIDE)).statusCode, 200);
  });

  it('aucune réponse de l’API ne contient motDePasseHache ni sel', async () => {
    const amorcage = await app.inject({
      method: 'POST',
      url: '/api/amorcage',
      payload: { anneeScolaire: anneeScolairePour(new Date()), identifiant: 'gestion', motDePasse: MOT_DE_PASSE_VALIDE },
    });
    const cookie = await connexion(app, 'gestion');
    const reponses = [
      amorcage,
      await app.inject({ method: 'POST', url: '/api/connexion', payload: { identifiant: 'gestion', motDePasse: MOT_DE_PASSE_VALIDE } }),
      await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie } }),
      await app.inject({ method: 'GET', url: '/api/amorcage' }),
      await app.inject({
        method: 'POST',
        url: '/api/moi/mot-de-passe',
        headers: { cookie },
        payload: { motDePasseActuel: MOT_DE_PASSE_VALIDE, nouveauMotDePasse: NOUVEAU_MOT_DE_PASSE },
      }),
    ];
    for (const reponse of reponses) {
      assert.doesNotMatch(reponse.body, /motDePasseHache/, reponse.body);
      assert.doesNotMatch(reponse.body, /"sel"/, reponse.body);
      assert.doesNotMatch(reponse.body, new RegExp(MOT_DE_PASSE_VALIDE), reponse.body);
      assert.doesNotMatch(reponse.body, new RegExp(NOUVEAU_MOT_DE_PASSE), reponse.body);
    }
  });

  it('POST /api/deconnexion invalide la session', async () => {
    await creerAdministrateur(db);
    const cookie = await connexion(app, 'gestion');
    assert.equal(await db.collection('sessions').countDocuments({}), 1);

    const reponse = await app.inject({ method: 'POST', url: '/api/deconnexion', headers: { cookie } });
    assert.equal(reponse.statusCode, 204);
    assert.equal(await db.collection('sessions').countDocuments({}), 0);
    assert.equal((await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie } })).statusCode, 401);
  });
});
