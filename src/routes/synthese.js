import { calculerSoldes } from '../domaine/soldes.js';
import { estAnneeValide } from '../domaine/annees.js';
import { erreurValidation } from '../erreurs.js';

const SOLDE_VIDE = { montantInitial: 0, report: 0, dotation: 0, depense: 0, restant: 0 };

/** Regroupe des éléments par identifiant de professeur. */
function parProfesseur(elements) {
  const groupes = new Map();
  for (const element of elements) {
    if (!groupes.has(element.professeurId)) groupes.set(element.professeurId, []);
    groupes.get(element.professeurId).push(element);
  }
  return groupes;
}

/** Vue d'une dépense de la synthèse : le chemin disque du justificatif n'en sort jamais. */
function vueDepense(depense) {
  return {
    _id: depense._id,
    date: depense.date,
    libelle: depense.libelle,
    montant: depense.montant,
    document: depense.document ? { nomOrigine: depense.document.nomOrigine } : null,
  };
}

const sommeDe = (lignes, champ) => lignes.reduce((total, ligne) => total + ligne[champ], 0);

/**
 * Synthèse d'une année scolaire pour la vue d'ensemble (gestionnaire seul : le
 * contrôle d'accès est fait par le hook d'autorisation). Les soldes viennent
 * tous de `calculerSoldes`, jamais recalculés ici.
 */
export async function routesSynthese(api, { obtenirDepots }) {
  api.get('/synthese', async (requete) => {
    const { professeurs, dotations, depenses, parametres } = obtenirDepots();
    let { annee } = requete.query ?? {};
    if (annee === undefined) {
      annee = (await parametres.lire())?.anneeScolaireCourante ?? null;
    } else if (!estAnneeValide(annee)) {
      throw erreurValidation('Le paramètre « annee » doit avoir la forme « 2026-2027 ».', { champ: 'annee' });
    }
    if (annee === null) {
      return { anneeScolaire: null, lignes: [], totaux: { dotation: 0, depense: 0, restant: 0 } };
    }

    // Le report d'une année est le restant de la précédente : on charge donc, en masse,
    // toutes les dotations (années antérieures comprises) et toutes les dépenses.
    const anneesConnues = await dotations.anneesConnues();
    const [tousProfesseurs, dotationsParAnnee, toutesDepenses] = await Promise.all([
      professeurs.lister(),
      Promise.all(anneesConnues.map((a) => dotations.listerParAnnee(a))),
      depenses.lister(),
    ]);
    const dotationsDuProfesseur = parProfesseur(dotationsParAnnee.flat());
    const depensesDuProfesseur = parProfesseur(toutesDepenses);

    const lignes = [];
    for (const professeur of tousProfesseurs) {
      const sesDotations = dotationsDuProfesseur.get(professeur._id) ?? [];
      const sesDepenses = depensesDuProfesseur.get(professeur._id) ?? [];
      const depensesAnnee = sesDepenses
        .filter((depense) => depense.anneeScolaire === annee)
        .sort((a, b) => a.date.localeCompare(b.date));
      const porteDotation = sesDotations.some((dotation) => dotation.anneeScolaire === annee);
      if (!professeur.actif && !porteDotation && depensesAnnee.length === 0) continue;

      const solde = calculerSoldes(sesDotations, sesDepenses)[annee] ?? SOLDE_VIDE;
      lignes.push({
        professeurId: professeur._id,
        nom: professeur.nom,
        prenom: professeur.prenom,
        actif: professeur.actif,
        montantInitial: solde.montantInitial,
        report: solde.report,
        dotation: solde.dotation,
        depense: solde.depense,
        restant: solde.restant,
        depenses: depensesAnnee.map(vueDepense),
      });
    }

    return {
      anneeScolaire: annee,
      lignes,
      totaux: { dotation: sommeDe(lignes, 'dotation'), depense: sommeDe(lignes, 'depense'), restant: sommeDe(lignes, 'restant') },
    };
  });
}
