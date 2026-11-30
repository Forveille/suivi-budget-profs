import { estAnneeValide } from '../domaine/annees.js';
import { erreurConflit, erreurIntrouvable, erreurValidation } from '../erreurs.js';
import { chargerCalculs } from './chargement.js';
import { booleenRequis, corpsDe, effectifRequis, motifSiNecessaire } from './validation.js';

const estDuplicata = (erreur) => erreur?.code === 11000;

/** Vue d'une dotation : jamais le tableau `modifications`, qui grossit sans fin. */
function vueDotation(dotation, professeur) {
  return {
    _id: dotation._id,
    professeurId: dotation.professeurId,
    annee: dotation.annee,
    elevesTranche1: dotation.elevesTranche1 ?? null,
    elevesTranche2: dotation.elevesTranche2 ?? null,
    reportActif: dotation.reportActif === true,
    ...(dotation.part1 !== undefined ? { part1: dotation.part1, part2: dotation.part2 } : {}),
    derniereModification: dotation.modifications?.at(-1)?.date ?? null,
    ...(professeur
      ? { professeur: { nom: professeur.nom, prenom: professeur.prenom, actif: professeur.actif === true } }
      : {}),
  };
}

/**
 * Routes des dotations (gestionnaire seul : le contrôle d'accès est fait par le hook
 * d'autorisation). Une dotation porte des effectifs et un choix de report, jamais un montant :
 * les parts sont calculées à la lecture.
 */
export async function routesDotations(api, { obtenirDepots }) {
  async function anneeDemandee(requete, { repliSurCourante }) {
    const { annee } = requete.query ?? {};
    if (annee === undefined && repliSurCourante) {
      const courante = (await obtenirDepots().parametres.lire())?.anneeCourante;
      if (courante) return courante;
    }
    if (!estAnneeValide(annee)) {
      throw erreurValidation('Le paramètre « annee » doit avoir la forme « 2026 ».', { champ: 'annee' });
    }
    return annee;
  }

  api.get('/dotations', async (requete) => {
    const annee = await anneeDemandee(requete, { repliSurCourante: true });
    const { professeurs, dotations } = await chargerCalculs(obtenirDepots());
    const parId = new Map(professeurs.map((professeur) => [professeur._id, professeur]));
    return dotations
      .filter((dotation) => dotation.annee === annee)
      .map((dotation) => vueDotation(dotation, parId.get(dotation.professeurId)));
  });

  api.put('/dotations/:professeurId', async (requete) => {
    const { dotations, professeurs } = obtenirDepots();
    const annee = await anneeDemandee(requete, { repliSurCourante: false });
    const professeur = await professeurs.parId(requete.params.professeurId);
    if (!professeur) throw erreurIntrouvable('Ce professeur n’existe pas.');
    const corps = corpsDe(requete);
    if (corps.montantInitial !== undefined) {
      throw erreurValidation('Le montant d’un professeur ne se saisit pas : il découle de ses effectifs.', { champ: 'montantInitial' });
    }

    const champs = {};
    if (corps.elevesTranche1 !== undefined) champs.elevesTranche1 = effectifRequis(corps.elevesTranche1, 'elevesTranche1');
    if (corps.elevesTranche2 !== undefined) champs.elevesTranche2 = effectifRequis(corps.elevesTranche2, 'elevesTranche2');
    if (corps.reportActif !== undefined) champs.reportActif = booleenRequis(corps.reportActif, 'reportActif');
    if (professeur.actif !== true && (champs.elevesTranche2 ?? null) !== null) {
      throw erreurValidation('Un professeur désactivé ne reçoit pas de tranche 2.', { champ: 'elevesTranche2' });
    }

    const existante = await dotations.parProfesseurEtAnnee(professeur._id, annee);
    if (!existante) {
      try {
        const creee = await dotations.enregistrer({
          professeurId: professeur._id,
          annee,
          elevesTranche1: champs.elevesTranche1 ?? null,
          elevesTranche2: champs.elevesTranche2 ?? null,
          reportActif: champs.reportActif ?? false,
          modifications: [],
          creeLe: new Date(),
        });
        return vueDotation(creee, professeur);
      } catch (erreur) {
        if (estDuplicata(erreur)) throw erreurConflit('Cette dotation vient d’être créée par une autre requête.', { champ: 'annee' });
        throw erreur;
      }
    }

    const motif = motifSiNecessaire(existante, champs, corps.motif);
    const modifiee = await dotations.modifier(professeur._id, annee, champs, motif);
    return vueDotation(modifiee, professeur);
  });
}
