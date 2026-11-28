import { appel } from './api.js';
import { afficherErreur } from './commun.js';
import { anneeScolaireDu } from './calculs.js';

const LONGUEUR_MINIMALE = 12;

const formulaire = document.getElementById('formulaire');
const champ = (identifiant) => formulaire.querySelector(`[identifier="${identifiant}"]`);

/** La page n'a de sens que sur une base vierge : sinon, retour à l'accueil. */
async function verifierEtat() {
  try {
    const { necessaire } = await appel('GET', '/api/amorcage');
    if (!necessaire) location.replace('index.html');
  } catch (erreur) {
    afficherErreur(erreur.message);
  }
}

formulaire.addEventListener('form-submit', async () => {
  if (!formulaire.valid) return;
  const motDePasse = champ('mot-de-passe').value;
  if (motDePasse.length < LONGUEUR_MINIMALE) {
    afficherErreur(`Le mot de passe doit comporter au moins ${LONGUEUR_MINIMALE} caractères.`);
    return;
  }
  if (motDePasse !== champ('confirmation').value) {
    afficherErreur('Le mot de passe et sa confirmation ne sont pas identiques.');
    return;
  }
  const identifiant = champ('identifiant').value;
  try {
    await appel('POST', '/api/amorcage', { anneeScolaire: champ('annee').value, identifiant, motDePasse });
    // Le compte vient d'être créé avec ce mot de passe : on ouvre la session pour éviter une double saisie.
    await appel('POST', '/api/connexion', { identifiant, motDePasse }).catch(() => {});
    location.replace('administration.html');
  } catch (erreur) {
    afficherErreur(erreur.message);
  }
});

champ('annee').value = anneeScolaireDu(new Date());
verifierEtat();
