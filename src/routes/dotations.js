import { estAnneeValide } from '../domaine/annees.js';
import { erreurConflit, erreurIntrouvable, erreurValidation } from '../erreurs.js';

const estDuplicata = (erreur) => erreur?.code === 11000;

const corpsDe = (requete) => (requete.body !== null && typeof requete.body === 'object' ? requete.body : {});

/** Montant en centimes : entier sûr, zéro admis (une dotation à 0 est légitime). */
function centimesRequis(valeur) {
  if (!Number.isSafeInteger(valeur) || valeur < 0) {
    throw erreurValidation('Le champ « montantInitial » doit être un nombre entier de centimes, positif ou nul.', { champ: 'montantInitial' });
  }
  return valeur;
}

/** Booléen strict : '0' ou 'false' venus d'un formulaire sont refusés, jamais interprétés. */
function booleenRequis(valeur) {
  if (typeof valeur !== 'boolean') {
    throw erreurValidation('Le champ « reportActif » doit être vrai ou faux.', { champ: 'reportActif' });
  }
  return valeur;
}

function motifRequis(valeur) {
  if (typeof valeur !== 'string' || valeur.trim() === '') {
    throw erreurValidation('Un motif est obligatoire pour modifier une dotation existante.', { champ: 'motif' });
  }
  return valeur.trim();
}

/** Vue d'une dotation : jamais le tableau `modifications`, qui grossit sans fin. */
function vueDotation(dotation, professeur) {
  return {
    _id: dotation._id,
    professeurId: dotation.professeurId,
    anneeScolaire: dotation.anneeScolaire,
    montantInitial: dotation.montantInitial,
    reportActif: dotation.reportActif === true,
    derniereModification: dotation.modifications?.at(-1)?.date ?? null,
    ...(professeur
      ? { professeur: { nom: professeur.nom, prenom: professeur.prenom, actif: professeur.actif === true } }
      : {}),
  };
}

/**
 * Routes des dotations (gestionnaire seul : le contrôle d'accès est fait par le
 * hook d'autorisation). Les montants circulent en centimes entiers.
 */
export async function routesDotations(api, { obtenirDepots }) {
  async function anneeDemandee(requete, { repliSurCourante }) {
    const { annee } = requete.query ?? {};
    if (annee === undefined && repliSurCourante) {
      const courante = (await obtenirDepots().parametres.lire())?.anneeScolaireCourante;
      if (courante) return courante;
    }
    if (!estAnneeValide(annee)) {
      throw erreurValidation('Le paramètre « annee » doit avoir la forme « 2026-2027 ».', { champ: 'annee' });
    }
    return annee;
  }

  api.get('/dotations', async (requete) => {
    const { dotations, professeurs } = obtenirDepots();
    const annee = await anneeDemandee(requete, { repliSurCourante: true });
    const [liste, tousProfesseurs] = await Promise.all([dotations.listerParAnnee(annee), professeurs.lister({})]);
    const parId = new Map(tousProfesseurs.map((professeur) => [professeur._id, professeur]));
    return liste.map((dotation) => vueDotation(dotation, parId.get(dotation.professeurId)));
  });

  api.put('/dotations/:professeurId', async (requete) => {
    const { dotations, professeurs } = obtenirDepots();
    const annee = await anneeDemandee(requete, { repliSurCourante: false });
    const professeur = await professeurs.parId(requete.params.professeurId);
    if (!professeur) throw erreurIntrouvable('Ce professeur n’existe pas.');
    const corps = corpsDe(requete);
    const existante = await dotations.parProfesseurEtAnnee(professeur._id, annee);

    if (!existante) {
      const montantInitial = centimesRequis(corps.montantInitial);
      const reportActif = corps.reportActif === undefined ? false : booleenRequis(corps.reportActif);
      try {
        const creee = await dotations.enregistrer({
          professeurId: professeur._id, anneeScolaire: annee, montantInitial, reportActif, modifications: [],
        });
        return vueDotation(creee, professeur);
      } catch (erreur) {
        if (estDuplicata(erreur)) throw erreurConflit('Cette dotation vient d’être créée par une autre requête.', { champ: 'annee' });
        throw erreur;
      }
    }

    const champs = {};
    if (corps.montantInitial !== undefined) champs.montantInitial = centimesRequis(corps.montantInitial);
    if (corps.reportActif !== undefined) champs.reportActif = booleenRequis(corps.reportActif);
    const change = Object.entries(champs).some(([champ, valeur]) => existante[champ] !== valeur);
    const modifiee = change
      ? await dotations.modifier(professeur._id, annee, champs, motifRequis(corps.motif))
      : existante;
    return vueDotation(modifiee, professeur);
  });
}
