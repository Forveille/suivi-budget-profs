import { appel } from './api.js';
import { afficherErreur } from './commun.js';

const formulaire = document.getElementById('formulaire');
const champ = (identifiant) => formulaire.querySelector(`[identifier="${identifiant}"]`);

/** Avant tout, vérifie que la base répond et que l'application est amorcée. */
async function verifierEtat() {
  try {
    const { baseConnectee } = await appel('GET', '/api/sante');
    if (!baseConnectee) {
      afficherErreur('La base de données est injoignable. Lancez Docker Desktop, puis exécutez « docker compose up -d » dans le dossier du projet, et rechargez la page.');
      return;
    }
    const { necessaire } = await appel('GET', '/api/amorcage');
    if (necessaire) location.replace('amorcage.html');
  } catch (erreur) {
    afficherErreur(erreur.message);
  }
}

formulaire.addEventListener('form-submit', async () => {
  if (!formulaire.valid) return;
  try {
    await appel('POST', '/api/connexion', { identifiant: champ('identifiant').value, motDePasse: champ('mot-de-passe').value });
    location.replace('index.html');
  } catch (erreur) {
    // Message de l'API tel quel : il est identique que l'identifiant existe ou non.
    afficherErreur(erreur.message);
  }
});

verifierEtat();
