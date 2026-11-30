import { randomInt } from 'node:crypto';
import {
  hacherMotDePasse,
  identifiantPropose,
  normaliserIdentifiant,
} from '../domaine/authentification.js';
import { erreurConflit, erreurIntrouvable, erreurValidation } from '../erreurs.js';
import { chargerCalculs, soldesDe } from './chargement.js';

/** Sans 0/O, 1/l/I : le gestionnaire recopie ce mot de passe sur un papier. */
const ALPHABET_MOT_DE_PASSE = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
const LONGUEUR_MOT_DE_PASSE_INITIAL = 16;

const MESSAGE_PROFESSEUR_INCONNU = 'Ce professeur n’existe pas.';

/**
 * Tire un mot de passe au hasard (`randomInt` évite le biais du modulo).
 * @returns {string}
 */
export const genererMotDePasseInitial = () => Array.from(
  { length: LONGUEUR_MOT_DE_PASSE_INITIAL },
  () => ALPHABET_MOT_DE_PASSE[randomInt(ALPHABET_MOT_DE_PASSE.length)],
).join('');

const estDuplicata = (erreur) => erreur?.code === 11000;

/** Valide une chaîne non vide ; rend sa version sans espaces de bord. */
function texteRequis(valeur, champ, libelle) {
  if (typeof valeur !== 'string' || valeur.trim() === '') {
    throw erreurValidation(`Le champ « ${libelle} » est obligatoire.`, { champ });
  }
  return valeur.trim();
}

const corpsDe = (requete) => (requete.body !== null && typeof requete.body === 'object' ? requete.body : {});

/** Vue publique d'un compte : jamais d'empreinte ni de sel. */
const vueCompte = (compte) => (compte
  ? { identifiant: compte.identifiant, actif: compte.actif === true, doitChangerMotDePasse: compte.doitChangerMotDePasse === true }
  : null);

const vueProfesseur = (professeur, compte) => ({
  _id: professeur._id,
  nom: professeur.nom,
  prenom: professeur.prenom,
  actif: professeur.actif === true,
  compte: vueCompte(compte),
});

/**
 * Routes de gestion des professeurs et de leurs comptes (gestionnaire seul : le
 * contrôle d'accès est fait par le hook d'autorisation).
 */
export async function routesProfesseurs(api, { obtenirDepots }) {
  /**
   * Un professeur qui part ne reçoit pas de tranche 2, et son reste de l'année courante (tranche 1
   * + report − dépenses) est reversé à la tranche 2 des autres. Le montant est figé ici (champ
   * `reverse`, journalisé) : une dépense saisie ensuite ne le change plus. Un reste négatif ne
   * reverse rien. Ses années passées ne bougent pas.
   */
  async function sortirDeLaTranche2(professeurId) {
    const depots = obtenirDepots();
    const anneeCourante = (await depots.parametres.lire())?.anneeCourante;
    if (!anneeCourante) return;
    const dotation = await depots.dotations.parProfesseurEtAnnee(professeurId, anneeCourante);
    if (!dotation) return;
    const solde = soldesDe(await chargerCalculs(depots), professeurId)[anneeCourante];
    const reste = solde ? solde.restant - solde.tranche2 : 0;
    const champs = {};
    if ((dotation.elevesTranche2 ?? null) !== null) champs.elevesTranche2 = null;
    if (reste > 0) champs.reverse = reste;
    if (Object.keys(champs).length > 0) await depots.dotations.modifier(professeurId, anneeCourante, champs, 'désactivation');
  }

  /** Réactivé, le professeur retrouve son reste de l'année courante (sa tranche 2 reste à saisir). */
  async function rendreLeReste(professeurId) {
    const { dotations, parametres } = obtenirDepots();
    const anneeCourante = (await parametres.lire())?.anneeCourante;
    if (!anneeCourante) return;
    const dotation = await dotations.parProfesseurEtAnnee(professeurId, anneeCourante);
    if ((dotation?.reverse ?? null) === null) return;
    await dotations.modifier(professeurId, anneeCourante, { reverse: null }, 'réactivation');
  }

  async function professeurExistant(id) {
    const professeur = await obtenirDepots().professeurs.parId(id);
    if (!professeur) throw erreurIntrouvable(MESSAGE_PROFESSEUR_INCONNU);
    return professeur;
  }

  api.get('/professeurs', async (requete) => {
    const { professeurs, comptes } = obtenirDepots();
    const liste = await professeurs.lister({ actifsSeulement: requete.query?.actifs === 'true' });
    return Promise.all(liste.map(async (professeur) => vueProfesseur(professeur, await comptes.parProfesseurId(professeur._id))));
  });

  api.post('/professeurs', async (requete, reponse) => {
    const corps = corpsDe(requete);
    const nom = texteRequis(corps.nom, 'nom', 'nom');
    const prenom = texteRequis(corps.prenom, 'prenom', 'prénom');
    const professeur = await obtenirDepots().professeurs.creer({ nom, prenom });
    return reponse.code(201).send(vueProfesseur(professeur, null));
  });

  api.put('/professeurs/:id', async (requete) => {
    const { professeurs, comptes, sessions } = obtenirDepots();
    const professeur = await professeurExistant(requete.params.id);
    const corps = corpsDe(requete);
    const champs = {};
    if (corps.nom !== undefined) champs.nom = texteRequis(corps.nom, 'nom', 'nom');
    if (corps.prenom !== undefined) champs.prenom = texteRequis(corps.prenom, 'prenom', 'prénom');
    if (corps.actif !== undefined) {
      if (typeof corps.actif !== 'boolean') throw erreurValidation('Le champ « actif » doit être vrai ou faux.', { champ: 'actif' });
      champs.actif = corps.actif;
    }
    const modifie = Object.keys(champs).length > 0 ? await professeurs.modifier(professeur._id, champs) : professeur;
    if (champs.actif === false && professeur.actif !== false) await sortirDeLaTranche2(professeur._id);
    if (champs.actif === true && professeur.actif === false) await rendreLeReste(professeur._id);
    let compte = await comptes.parProfesseurId(professeur._id);
    if (compte && champs.actif !== undefined) {
      compte = await comptes.modifier(compte._id, { actif: champs.actif });
      // Accès coupé tout de suite, pas à l'expiration du cookie.
      if (champs.actif === false) await sessions.supprimerParCompte(compte._id);
    }
    return vueProfesseur(modifie, compte);
  });

  api.post('/professeurs/:id/compte', async (requete, reponse) => {
    const { comptes } = obtenirDepots();
    const professeur = await professeurExistant(requete.params.id);
    const corps = corpsDe(requete);
    const identifiant = corps.identifiant === undefined
      ? identifiantPropose(professeur.prenom, professeur.nom)
      : normaliserIdentifiant(texteRequis(corps.identifiant, 'identifiant', 'identifiant'));
    if (await comptes.parProfesseurId(professeur._id)) {
      throw erreurConflit('Ce professeur a déjà un compte.', { champ: 'professeur' });
    }
    const motDePasseInitial = genererMotDePasseInitial();
    const { motDePasseHache, sel } = await hacherMotDePasse(motDePasseInitial);
    let compte;
    try {
      compte = await comptes.creer({
        identifiant,
        role: 'professeur',
        professeurId: professeur._id,
        motDePasseHache,
        sel,
        actif: professeur.actif === true,
        doitChangerMotDePasse: true,
        echecsConsecutifs: 0,
        bloqueJusqua: null,
      });
    } catch (erreur) {
      if (estDuplicata(erreur)) throw erreurConflit('Cet identifiant est déjà pris.', { champ: 'identifiant' });
      throw erreur;
    }
    return reponse.code(201).header('Cache-Control', 'no-store').send({ identifiant: compte.identifiant, motDePasseInitial });
  });

  api.post('/professeurs/:id/compte/mot-de-passe', async (requete, reponse) => {
    const { comptes, sessions } = obtenirDepots();
    const professeur = await professeurExistant(requete.params.id);
    const compte = await comptes.parProfesseurId(professeur._id);
    if (!compte) throw erreurIntrouvable('Ce professeur n’a pas encore de compte.');
    const motDePasseInitial = genererMotDePasseInitial();
    const { motDePasseHache, sel } = await hacherMotDePasse(motDePasseInitial);
    await comptes.modifier(compte._id, {
      motDePasseHache,
      sel,
      doitChangerMotDePasse: true,
      echecsConsecutifs: 0,
      bloqueJusqua: null,
    });
    await sessions.supprimerParCompte(compte._id);
    return reponse.header('Cache-Control', 'no-store').send({ motDePasseInitial });
  });
}
