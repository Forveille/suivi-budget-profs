import { ErreurApplicative, erreurAuthentification, erreurInterdit, erreurValidation } from './erreurs.js';

/** Nom du cookie de session, signé et `HttpOnly`. */
export const NOM_COOKIE_SESSION = 'session';

/** Durée de vie d'une session, en heures. */
export const DUREE_SESSION_HEURES = 12;

export const MESSAGE_BASE_ABSENTE = 'La base de données est injoignable. Démarrez-la avec « docker compose up -d », puis réessayez.';
export const MESSAGE_SESSION_REQUISE = 'Session absente ou expirée. Connectez-vous.';
export const MESSAGE_CHANGEMENT_REQUIS = 'Changez votre mot de passe avant d’accéder au reste de l’application.';
export const MESSAGE_RESERVE_GESTIONNAIRE = 'Cette page est réservée au gestionnaire.';
export const MESSAGE_RESERVE_PROFESSEUR = 'Cet espace est réservé aux professeurs.';

/** Routes ouvertes sans session. */
export const ROUTES_PUBLIQUES = [
  'GET /api/sante',
  'GET /api/amorcage',
  'POST /api/amorcage',
  'POST /api/connexion',
];

/**
 * Liste blanche exhaustive des routes ouvertes au rôle `professeur`.
 * Toute route `/api` absente de cette table lui est refusée, qu'elle existe ou non.
 */
export const ROUTES_PROFESSEUR = [
  'GET /api/moi',
  'POST /api/moi/mot-de-passe',
  'POST /api/deconnexion',
  'GET /api/mon-espace',
  'GET /api/mon-espace/depenses/:id/document',
];

/** Routes de l'espace professeur : l'administrateur n'y a rien à faire. */
export const ROUTES_ESPACE_PROFESSEUR = [
  'GET /api/mon-espace',
  'GET /api/mon-espace/depenses/:id/document',
];

/** Seules routes encore ouvertes tant que le mot de passe doit être changé. */
export const ROUTES_CHANGEMENT_MOT_DE_PASSE = [
  'GET /api/moi',
  'POST /api/moi/mot-de-passe',
  'POST /api/deconnexion',
];

const segments = (chemin) => chemin.split('/').filter((segment) => segment !== '');

/**
 * Segments du chemin demandé, décodés comme le routeur les décode : sans cela,
 * `/api/%6Don-espace` ne ressemblerait pas à `/api/mon-espace` ici alors qu'il
 * atteint bien son gestionnaire. Un encodage invalide est refusé en 400 : en
 * pratique Fastify le refuse avant le hook, c'est un filet de sécurité.
 * @param {string} url
 * @returns {string[]}
 */
function segmentsDemandes(url) {
  const chemin = url.split('?')[0].split('#')[0];
  try {
    return segments(chemin).map(decodeURIComponent);
  } catch {
    throw erreurValidation('L’adresse demandée est mal encodée.');
  }
}

// `HEAD` est un `GET` sans corps, et Fastify en expose un d'office devant chaque
// `GET` : les deux méthodes doivent lire la même table, sans quoi une liste noire
// se contourne en changeant de verbe.
const methodeComparable = (methode) => (methode === 'HEAD' ? 'GET' : methode);

/**
 * Dit si `methode chemin` correspond au motif `'GET /api/truc/:id'`.
 * @param {string} motif
 * @param {string} methode
 * @param {string[]} recus segments déjà décodés
 * @returns {boolean}
 */
function correspond(motif, methode, recus) {
  const [methodeMotif, cheminMotif] = motif.split(' ');
  if (methodeMotif !== methodeComparable(methode)) return false;
  const attendus = segments(cheminMotif);
  if (attendus.length !== recus.length) return false;
  return attendus.every((attendu, rang) => (attendu.startsWith(':') ? recus[rang].length > 0 : attendu === recus[rang]));
}

/**
 * Dit si la requête figure dans une table de routes.
 * @param {string[]} routes
 * @param {string} methode
 * @param {string | string[]} chemin chemin décodé, ou ses segments
 */
export const figureDans = (routes, methode, chemin) => {
  const recus = Array.isArray(chemin) ? chemin : segments(chemin);
  return routes.some((motif) => correspond(motif, methode, recus));
};

/**
 * Lit le cookie signé, charge la session et le compte, ou lève un 401.
 * @returns {Promise<{ identifiantSession: string, compte: object }>}
 */
async function chargerSession(requete, depots) {
  const valeurSignee = requete.cookies?.[NOM_COOKIE_SESSION];
  if (typeof valeurSignee !== 'string' || valeurSignee === '') throw erreurAuthentification(MESSAGE_SESSION_REQUISE);

  const { valid, value } = requete.unsignCookie(valeurSignee);
  if (!valid || typeof value !== 'string' || value === '') throw erreurAuthentification(MESSAGE_SESSION_REQUISE);

  const session = await depots.sessions.parId(value);
  if (!session || !(session.expireLe instanceof Date) || session.expireLe.getTime() <= Date.now()) {
    throw erreurAuthentification(MESSAGE_SESSION_REQUISE);
  }

  const compte = typeof session.compteId === 'string' ? await depots.comptes.parId(session.compteId) : null;
  if (!compte || compte.actif !== true) throw erreurAuthentification(MESSAGE_SESSION_REQUISE);

  return { identifiantSession: value, compte };
}

/**
 * Hook `onRequest` unique : seul endroit où l'accès à `/api` est décidé.
 * Ordre : base absente, route publique, session, changement de mot de passe, rôle.
 * @param {{ obtenirDepots: () => ({ comptes: object, sessions: object } | null) }} options
 */
export function creerHookAutorisation({ obtenirDepots }) {
  return async function autoriser(requete) {
    const methode = requete.method;
    const chemin = segmentsDemandes(requete.url);
    // Insensible à la casse : la garde ne doit pas dépendre du réglage
    // `caseSensitive` du routeur, qu'un jour quelqu'un changera.
    if (chemin[0]?.toLowerCase() !== 'api') return;

    const depots = obtenirDepots();
    if (!depots) {
      if (figureDans(['GET /api/sante'], methode, chemin)) return;
      throw new ErreurApplicative(503, MESSAGE_BASE_ABSENTE);
    }

    if (figureDans(ROUTES_PUBLIQUES, methode, chemin)) return;

    const { identifiantSession, compte } = await chargerSession(requete, depots);
    requete.identifiantSession = identifiantSession;
    requete.compte = {
      _id: compte._id,
      identifiant: compte.identifiant,
      role: compte.role,
      professeurId: compte.professeurId ?? null,
      doitChangerMotDePasse: compte.doitChangerMotDePasse === true,
    };
    requete.session = {
      compteId: requete.compte._id,
      role: requete.compte.role,
      professeurId: requete.compte.professeurId,
    };

    if (requete.compte.doitChangerMotDePasse && !figureDans(ROUTES_CHANGEMENT_MOT_DE_PASSE, methode, chemin)) {
      throw erreurInterdit(MESSAGE_CHANGEMENT_REQUIS);
    }

    if (requete.session.role === 'professeur') {
      if (!figureDans(ROUTES_PROFESSEUR, methode, chemin)) throw erreurInterdit(MESSAGE_RESERVE_GESTIONNAIRE);
      return;
    }
    if (requete.session.role === 'administrateur') {
      if (figureDans(ROUTES_ESPACE_PROFESSEUR, methode, chemin)) throw erreurInterdit(MESSAGE_RESERVE_PROFESSEUR);
      return;
    }
    throw erreurInterdit(MESSAGE_RESERVE_GESTIONNAIRE);
  };
}
