import { construireApplication } from '../../src/application.js';
import { creerDepotComptes } from '../../src/depots/comptes.js';
import { creerDepotProfesseurs } from '../../src/depots/professeurs.js';
import { hacherMotDePasse, identifiantPropose } from '../../src/domaine/authentification.js';

/** Mot de passe de test, assez long pour passer `verifierForceMotDePasse`. */
export const MOT_DE_PASSE_VALIDE = 'mot-de-passe-de-test';

/**
 * Construit l'application de test sur la base donnée (journal silencieux).
 * @param {import('mongodb').Db | null} db
 * @param {{ cookieSecure?: boolean }} [options]
 */
export function creerApplication(db, options = {}) {
  return construireApplication({ db, ...options });
}

/**
 * Crée un compte administrateur directement en base.
 * @param {import('mongodb').Db} db
 */
export async function creerAdministrateur(db, { identifiant = 'gestion', motDePasse = MOT_DE_PASSE_VALIDE, doitChangerMotDePasse = false } = {}) {
  const { motDePasseHache, sel } = await hacherMotDePasse(motDePasse);
  const compte = await creerDepotComptes(db).creer({
    identifiant,
    role: 'administrateur',
    professeurId: null,
    motDePasseHache,
    sel,
    actif: true,
    doitChangerMotDePasse,
    echecsConsecutifs: 0,
    bloqueJusqua: null,
  });
  return { compte, identifiant: compte.identifiant, motDePasse };
}

/**
 * Crée un professeur et son compte de consultation.
 * @param {import('mongodb').Db} db
 */
export async function creerProfesseurAvecCompte(db, { nom = 'Durand', prenom = 'Anne', motDePasse = MOT_DE_PASSE_VALIDE, doitChangerMotDePasse = false } = {}) {
  const professeur = await creerDepotProfesseurs(db).creer({ nom, prenom });
  const { motDePasseHache, sel } = await hacherMotDePasse(motDePasse);
  const compte = await creerDepotComptes(db).creer({
    identifiant: identifiantPropose(prenom, nom),
    role: 'professeur',
    professeurId: professeur._id,
    motDePasseHache,
    sel,
    actif: true,
    doitChangerMotDePasse,
    echecsConsecutifs: 0,
    bloqueJusqua: null,
  });
  return { professeur, compte, identifiant: compte.identifiant, motDePasse };
}

/**
 * Se connecte et rend l'en-tête `cookie` à rejouer sur les requêtes suivantes.
 * @returns {Promise<string>}
 */
export async function connexion(app, identifiant, motDePasse = MOT_DE_PASSE_VALIDE) {
  const reponse = await app.inject({ method: 'POST', url: '/api/connexion', payload: { identifiant, motDePasse } });
  if (reponse.statusCode !== 200) {
    throw new Error(`Connexion refusée pour « ${identifiant} » : ${reponse.statusCode} ${reponse.body}`);
  }
  const entete = reponse.headers['set-cookie'];
  const premier = Array.isArray(entete) ? entete[0] : entete;
  return premier.split(';')[0];
}
