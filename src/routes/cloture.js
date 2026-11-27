import { anneeSuivante, estAnneeValide } from '../domaine/annees.js';
import { construireDotations, preparerCloture } from '../domaine/cloture.js';
import { erreurValidation } from '../erreurs.js';

/** Regroupe des éléments par identifiant de professeur, en objet simple attendu par le domaine. */
function parProfesseur(elements) {
  const groupes = {};
  for (const element of elements) (groupes[element.professeurId] ??= []).push(element);
  return groupes;
}

/**
 * Clôture d'année scolaire (gestionnaire seul : le contrôle d'accès est fait par le hook
 * d'autorisation). Les règles métier vivent dans le domaine ; la route charge, délègue, écrit.
 */
export async function routesCloture(api, { obtenirDepots }) {
  api.get('/annees/cloture', async (requete) => {
    const { professeurs, dotations, depenses, parametres } = obtenirDepots();
    let { annee } = requete.query ?? {};
    if (annee === undefined) {
      annee = (await parametres.lire())?.anneeScolaireCourante ?? null;
      if (annee === null) {
        throw erreurValidation('Aucune année courante n’est définie : précisez l’année à clôturer avec le paramètre « annee ».', { champ: 'annee' });
      }
    } else if (!estAnneeValide(annee)) {
      throw erreurValidation('Le paramètre « annee » doit avoir la forme « 2026-2027 ».', { champ: 'annee' });
    }

    const [tousProfesseurs, toutesDotations, toutesDepenses] = await Promise.all([
      professeurs.lister({ actifsSeulement: true }),
      Promise.all((await dotations.anneesConnues()).map((a) => dotations.listerParAnnee(a))),
      depenses.lister(),
    ]);
    return preparerCloture({
      anneeSource: annee,
      professeurs: tousProfesseurs,
      dotationsParProfesseur: parProfesseur(toutesDotations.flat()),
      depensesParProfesseur: parProfesseur(toutesDepenses),
    });
  });

  api.post('/annees/cloture', async (requete) => {
    const { professeurs, dotations, parametres } = obtenirDepots();
    const { anneeSource, anneeCible, choix } = requete.body ?? {};
    if (!estAnneeValide(anneeSource)) {
      throw erreurValidation('« anneeSource » doit avoir la forme « 2026-2027 ».', { champ: 'anneeSource' });
    }
    if (anneeCible !== anneeSuivante(anneeSource)) {
      throw erreurValidation(`« anneeCible » doit être l’année qui suit ${anneeSource}.`, { champ: 'anneeCible', attendue: anneeSuivante(anneeSource) });
    }
    if (!Array.isArray(choix) || !choix.every((element) => element !== null && typeof element === 'object' && !Array.isArray(element))) {
      throw erreurValidation('« choix » doit être une liste d’objets, un par professeur.', { champ: 'choix' });
    }

    const nouvelles = construireDotations({
      anneeCible,
      choix,
      dotationsExistantes: await dotations.listerParAnnee(anneeCible),
    });

    // Une dotation orpheline resterait invisible de la synthèse : on refuse tout identifiant inconnu
    // (actif ou non : une désactivation entre la préparation et l'envoi ne doit rien bloquer).
    const connus = new Set((await professeurs.lister()).map((professeur) => professeur._id));
    const inconnus = nouvelles.map((dotation) => dotation.professeurId).filter((id) => !connus.has(id));
    if (inconnus.length > 0) {
      throw erreurValidation('Certains professeurs du choix n’existent pas.', { champ: 'choix', professeurIds: inconnus });
    }

    await dotations.insererPlusieurs(nouvelles);
    // Si cette bascule échoue, l'erreur remonte : un échec visible vaut mieux qu'une année courante fausse.
    await parametres.ecrire({ anneeScolaireCourante: anneeCible });
    return { anneeScolaireCourante: anneeCible, dotationsCreees: nouvelles.length };
  });
}
