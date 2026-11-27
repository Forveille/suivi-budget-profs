import { appel } from './api.js';
import { afficherErreur, afficherMessage, afficherNavigation, exigerRole } from './commun.js';

const moi = await exigerRole(null);
afficherNavigation('mot-de-passe', moi);

const formulaire = document.getElementById('formulaire');
const champ = (identifiant) => formulaire.querySelector(`[identifier="${identifiant}"]`);

if (moi.doitChangerMotDePasse) {
  afficherMessage('Vous devez choisir un nouveau mot de passe avant de continuer.', 'warning');
}

formulaire.addEventListener('form-submit', async () => {
  if (!formulaire.valid) return;
  if (champ('nouveau').value !== champ('confirmation').value) {
    afficherErreur('Le nouveau mot de passe et sa confirmation ne sont pas identiques.');
    return;
  }
  try {
    await appel('POST', '/api/moi/mot-de-passe', {
      motDePasseActuel: champ('actuel').value,
      nouveauMotDePasse: champ('nouveau').value,
    });
    location.replace('index.html');
  } catch (erreur) {
    afficherErreur(erreur.message);
  }
});
