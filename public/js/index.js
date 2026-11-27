import { appel } from './api.js';
import { afficherErreur, afficherNavigation, creer, enEuros, exigerRole } from './commun.js';

const moi = await exigerRole(null);
if (moi.role === 'professeur') {
  location.replace('mon-espace.html');
} else {
  afficherNavigation('index', moi);

  for (const bouton of document.querySelectorAll('[data-page]')) {
    bouton.addEventListener('click', () => location.assign(bouton.dataset.page));
  }
  document.getElementById('acces').hidden = false;

  try {
    const synthese = await appel('GET', '/api/synthese');
    const texte = synthese.anneeScolaire === null
      ? 'Aucune année scolaire n’est encore paramétrée.'
      : `Année scolaire ${synthese.anneeScolaire} : ${enEuros(synthese.totaux.restant)} € restants sur l’ensemble des professeurs.`;
    document.getElementById('bandeau').replaceChildren(creer('mg-message', { variant: 'info' }, texte));
  } catch (erreur) {
    afficherErreur(erreur.message);
  }
}
