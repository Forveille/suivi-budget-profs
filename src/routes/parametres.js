import { estAnneeValide } from '../domaine/annees.js';
import { erreurValidation } from '../erreurs.js';

/**
 * Routes des paramètres de l'application (gestionnaire seul : le contrôle
 * d'accès est fait par le hook d'autorisation).
 */
export async function routesParametres(api, { obtenirDepots }) {
  const lireVue = async () => ({
    anneeCourante: (await obtenirDepots().parametres.lire())?.anneeCourante ?? null,
  });

  // Base vierge : on rend une année nulle (et non un 404), c'est ce qui déclenche l'amorçage côté interface.
  api.get('/parametres', lireVue);

  api.put('/parametres', async (requete) => {
    const { anneeCourante } = requete.body !== null && typeof requete.body === 'object' ? requete.body : {};
    if (!estAnneeValide(anneeCourante)) {
      throw erreurValidation('L’année courante doit avoir la forme « 2026 ».', { champ: 'anneeCourante' });
    }
    await obtenirDepots().parametres.ecrire({ anneeCourante });
    return lireVue();
  });
}
