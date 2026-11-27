// Accès à l'API : tout passe par ici, pour que les erreurs aient la même forme partout.

const MESSAGE_BASE_INJOIGNABLE = 'La base de données est injoignable. Lancez Docker Desktop, puis exécutez « docker compose up -d » dans le dossier du projet, et rechargez la page.';
const MESSAGE_SERVEUR_INJOIGNABLE = 'Le serveur ne répond pas. Vérifiez qu’il est démarré (« npm start »), puis rechargez la page.';
const MESSAGE_REPONSE_INATTENDUE = 'Le serveur a rendu une réponse inattendue.';

/** Erreur d'API : `message` et `details` viennent de la réponse, `statut` du code HTTP (0 sans réponse). */
function creerErreur(message, details = {}, statut = 0) {
  const erreur = new Error(message);
  erreur.details = details;
  erreur.statut = statut;
  return erreur;
}

async function lireCorps(reponse) {
  const texte = await reponse.text();
  if (texte === '') return {};
  try {
    return JSON.parse(texte);
  } catch {
    return {};
  }
}

async function envoyer(methode, chemin, options) {
  let reponse;
  try {
    reponse = await fetch(chemin, { method: methode, credentials: 'same-origin', ...options });
  } catch {
    throw creerErreur(MESSAGE_SERVEUR_INJOIGNABLE);
  }
  const corps = await lireCorps(reponse);
  if (reponse.ok) return corps;

  if (reponse.status === 503) throw creerErreur(MESSAGE_BASE_INJOIGNABLE, corps.details, 503);
  // Sur la page de connexion, un 401 est un échec d'identification : l'usager doit lire le message.
  if (reponse.status === 401 && !location.pathname.endsWith('/connexion.html')) {
    location.replace('connexion.html');
  }
  throw creerErreur(corps.message ?? MESSAGE_REPONSE_INATTENDUE, corps.details, reponse.status);
}

/**
 * Appelle l'API en JSON. Rend le corps décodé ; lève une `Error` (`message`, `details`, `statut`) sinon.
 * Un 401 renvoie vers `connexion.html`.
 * @param {string} methode
 * @param {string} chemin
 * @param {object} [corps]
 */
export function appel(methode, chemin, corps) {
  const options = corps === undefined
    ? {}
    : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) };
  return envoyer(methode, chemin, options);
}

/**
 * Envoie un formulaire multipart (dépense avec justificatif). Le navigateur fixe
 * lui-même l'en-tête `Content-Type`, frontière comprise.
 * @param {string} methode
 * @param {string} chemin
 * @param {FormData} formData
 */
export function envoyerFormulaire(methode, chemin, formData) {
  return envoyer(methode, chemin, { body: formData });
}
