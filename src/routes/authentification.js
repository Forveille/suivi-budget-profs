import { DUREE_SESSION_HEURES, NOM_COOKIE_SESSION } from '../autorisation.js';
import {
  apresEchec,
  evaluerBlocage,
  hacherMotDePasse,
  verifierForceMotDePasse,
  verifierMotDePasse,
} from '../domaine/authentification.js';
import { erreurAuthentification, erreurValidation } from '../erreurs.js';

/** Message volontairement identique que l'identifiant existe ou non. */
const MESSAGE_ECHEC_CONNEXION = 'Identifiant ou mot de passe incorrect.';

// Empreinte factice : vérifiée quand l'identifiant est inconnu, pour que le
// temps de réponse ne révèle pas l'existence d'un compte.
const HACHE_FACTICE = '0'.repeat(128);
const SEL_FACTICE = '0'.repeat(32);

const optionsCookie = (cookieSecure) => ({
  path: '/',
  httpOnly: true,
  sameSite: 'lax',
  secure: cookieSecure,
  signed: true,
  maxAge: DUREE_SESSION_HEURES * 3600,
});

/**
 * Profil renvoyé par l'API : jamais d'empreinte ni de sel.
 * @returns {Promise<{ identifiant: string, role: string, professeurId: string | null, nomAffiche: string, doitChangerMotDePasse: boolean }>}
 */
async function profil(compte, professeurs) {
  const professeur = compte.role === 'professeur' && typeof compte.professeurId === 'string'
    ? await professeurs.parId(compte.professeurId)
    : null;
  return {
    identifiant: compte.identifiant,
    role: compte.role,
    professeurId: compte.professeurId ?? null,
    nomAffiche: professeur ? `${professeur.prenom} ${professeur.nom}` : compte.identifiant,
    doitChangerMotDePasse: compte.doitChangerMotDePasse === true,
  };
}

/**
 * Ouvre une session pour un compte et pose le cookie signé.
 * @returns {Promise<void>}
 */
async function ouvrirSession(reponse, { sessions, compte, maintenant, cookieSecure }) {
  const session = await sessions.creer({
    compteId: compte._id,
    role: compte.role,
    professeurId: compte.professeurId ?? null,
    dureeHeures: DUREE_SESSION_HEURES,
    maintenant,
  });
  reponse.setCookie(NOM_COOKIE_SESSION, session._id, optionsCookie(cookieSecure));
}

/**
 * Connexion, déconnexion et compte de l'utilisateur connecté.
 * @param {import('fastify').FastifyInstance} instance
 * @param {{ obtenirDepots: () => object, cookieSecure: boolean }} options
 */
export async function routesAuthentification(instance, { obtenirDepots, cookieSecure }) {
  instance.post('/connexion', async (requete, reponse) => {
    const { comptes, sessions, professeurs } = obtenirDepots();
    const { identifiant, motDePasse } = requete.body ?? {};
    if (typeof identifiant !== 'string' || typeof motDePasse !== 'string') {
      throw erreurValidation('L’identifiant et le mot de passe sont obligatoires.');
    }

    const maintenant = new Date();
    const compte = await comptes.parIdentifiant(identifiant);
    if (!compte || compte.actif !== true) {
      await verifierMotDePasse(motDePasse, HACHE_FACTICE, SEL_FACTICE);
      throw erreurAuthentification(MESSAGE_ECHEC_CONNEXION);
    }
    if (evaluerBlocage(compte, maintenant).bloque) {
      // Même empreinte factice que pour un identifiant inconnu : sans elle, la
      // réponse immédiate d'un compte bloqué trahirait qu'il existe.
      await verifierMotDePasse(motDePasse, HACHE_FACTICE, SEL_FACTICE);
      throw erreurAuthentification(MESSAGE_ECHEC_CONNEXION);
    }
    if (!(await verifierMotDePasse(motDePasse, compte.motDePasseHache, compte.sel))) {
      await comptes.modifier(compte._id, apresEchec({ echecsConsecutifs: compte.echecsConsecutifs ?? 0 }, maintenant));
      throw erreurAuthentification(MESSAGE_ECHEC_CONNEXION);
    }

    await comptes.modifier(compte._id, { echecsConsecutifs: 0, bloqueJusqua: null, derniereConnexion: maintenant });
    await ouvrirSession(reponse, { sessions, compte, maintenant, cookieSecure });
    return profil(compte, professeurs);
  });

  instance.post('/deconnexion', async (requete, reponse) => {
    const { sessions } = obtenirDepots();
    if (typeof requete.identifiantSession === 'string') await sessions.supprimer(requete.identifiantSession);
    reponse.clearCookie(NOM_COOKIE_SESSION, { path: '/' });
    return reponse.code(204).send();
  });

  instance.get('/moi', async (requete) => {
    const { professeurs } = obtenirDepots();
    return profil(requete.compte, professeurs);
  });

  instance.post('/moi/mot-de-passe', async (requete, reponse) => {
    const { comptes, sessions, professeurs } = obtenirDepots();
    const { motDePasseActuel, nouveauMotDePasse } = requete.body ?? {};
    if (typeof motDePasseActuel !== 'string' || typeof nouveauMotDePasse !== 'string') {
      throw erreurValidation('Le mot de passe actuel et le nouveau mot de passe sont obligatoires.');
    }

    const compte = await comptes.parId(requete.session.compteId);
    if (!compte || !(await verifierMotDePasse(motDePasseActuel, compte.motDePasseHache, compte.sel))) {
      throw erreurAuthentification('Le mot de passe actuel est incorrect.');
    }
    verifierForceMotDePasse(nouveauMotDePasse);

    const maintenant = new Date();
    const { motDePasseHache, sel } = await hacherMotDePasse(nouveauMotDePasse);
    const majour = await comptes.modifier(compte._id, {
      motDePasseHache,
      sel,
      doitChangerMotDePasse: false,
      motDePasseChangeLe: maintenant,
    });

    // Changer de mot de passe ferme les sessions ouvertes ailleurs ; l'appelant en reçoit une neuve.
    await sessions.supprimerParCompte(compte._id);
    await ouvrirSession(reponse, { sessions, compte: majour, maintenant, cookieSecure });
    return profil(majour, professeurs);
  });
}
