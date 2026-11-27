import { estAnneeValide } from '../domaine/annees.js';
import { erreurValidation } from '../erreurs.js';

/**
 * Routes des paramètres de l'application (gestionnaire seul : le contrôle
 * d'accès est fait par le hook d'autorisation).
 */
export async function routesParametres(api, { obtenirDepots }) {
  const lireVue = async () => ({
    anneeScolaireCourante: (await obtenirDepots().parametres.lire())?.anneeScolaireCourante ?? null,
  });

  // Base vierge : on rend une année nulle (et non un 404), c'est ce qui déclenche l'amorçage côté interface.
  api.get('/parametres', lireVue);

  api.put('/parametres', async (requete) => {
    const { anneeScolaireCourante } = requete.body !== null && typeof requete.body === 'object' ? requete.body : {};
    if (!estAnneeValide(anneeScolaireCourante)) {
      throw erreurValidation('L’année scolaire courante doit avoir la forme « 2026-2027 ».', { champ: 'anneeScolaireCourante' });
    }
    await obtenirDepots().parametres.ecrire({ anneeScolaireCourante });
    return lireVue();
  });
}
