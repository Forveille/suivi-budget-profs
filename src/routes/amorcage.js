import { estAnneeValide } from '../domaine/annees.js';
import { hacherMotDePasse, normaliserIdentifiant, verifierForceMotDePasse } from '../domaine/authentification.js';
import { erreurConflit, erreurValidation } from '../erreurs.js';

const CODE_DUPLICATION = 11000;

/**
 * Amorçage : première ouverture de l'application, sur une base encore vierge.
 * @param {import('fastify').FastifyInstance} instance
 * @param {{ obtenirDepots: () => object }} options
 */
export async function routesAmorcage(instance, { obtenirDepots }) {
  instance.get('/amorcage', async () => {
    const { comptes } = obtenirDepots();
    return { necessaire: !(await comptes.existeAdministrateur()) };
  });

  instance.post('/amorcage', async (requete, reponse) => {
    const { comptes, parametres } = obtenirDepots();
    const { anneeScolaire, identifiant, motDePasse } = requete.body ?? {};

    if (await comptes.existeAdministrateur()) {
      throw erreurConflit('L’amorçage a déjà été fait : un compte gestionnaire existe.');
    }
    if (typeof identifiant !== 'string' || normaliserIdentifiant(identifiant) === '') {
      throw erreurValidation('L’identifiant du gestionnaire est obligatoire.');
    }
    if (!estAnneeValide(anneeScolaire)) {
      throw erreurValidation('L’année scolaire est invalide.', { attendu: 'AAAA-AAAA' });
    }
    verifierForceMotDePasse(motDePasse);

    const { motDePasseHache, sel } = await hacherMotDePasse(motDePasse);
    let compte;
    try {
      compte = await comptes.creer({
        identifiant,
        role: 'administrateur',
        professeurId: null,
        motDePasseHache,
        sel,
        actif: true,
        doitChangerMotDePasse: false,
        echecsConsecutifs: 0,
        bloqueJusqua: null,
        creeLe: new Date(),
      });
    } catch (erreur) {
      if (erreur.code === CODE_DUPLICATION) throw erreurConflit('Cet identifiant est déjà utilisé.');
      throw erreur;
    }
    await parametres.ecrire({ anneeScolaireCourante: anneeScolaire });

    return reponse.code(201).send({ identifiant: compte.identifiant, role: compte.role, anneeScolaire });
  });
}
