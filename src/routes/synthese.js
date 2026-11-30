import { estAnneeValide } from '../domaine/annees.js';
import { calculerRepartition } from '../domaine/repartition.js';
import { erreurValidation } from '../erreurs.js';
import { chargerCalculs, soldesDe } from './chargement.js';
import { vueReversements } from './fiches.js';

const SOLDE_VIDE = { tranche1: 0, tranche2: 0, report: 0, dotation: 0, depense: 0, reverse: 0, restant: 0 };

/** Le détail du calcul de l'année, sans aucune part individuelle. */
const vueRepartition = (repartition, professeurs) => {
  const { complete, montantAlloue, administratif, aPartager, enveloppe1, enveloppe2, reverse, enveloppe2Totale, tranche2Repartie } = repartition;
  return { complete, montantAlloue, administratif, aPartager, enveloppe1, enveloppe2, reverse, reversements: vueReversements(repartition, professeurs), enveloppe2Totale, tranche2Repartie };
};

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
 * Synthèse d'une année pour la vue d'ensemble (gestionnaire seul : le
 * contrôle d'accès est fait par le hook d'autorisation). Les soldes viennent
 * tous de `calculerSoldes`, jamais recalculés ici.
 */
export async function routesSynthese(api, { obtenirDepots }) {
  api.get('/synthese', async (requete) => {
    const depots = obtenirDepots();
    let { annee } = requete.query ?? {};
    if (annee === undefined) {
      annee = (await depots.parametres.lire())?.anneeCourante ?? null;
    } else if (!estAnneeValide(annee)) {
      throw erreurValidation('Le paramètre « annee » doit avoir la forme « 2026 ».', { champ: 'annee' });
    }
    if (annee === null) {
      return { annee: null, repartition: vueRepartition(calculerRepartition(null, [], []), []), lignes: [], totaux: { tranche1: 0, tranche2: 0, dotation: 0, depense: 0, restant: 0 } };
    }

    // Le partage d'une année dépend de tous les professeurs, et son report du restant de la
    // précédente : on charge donc tout, en masse (`chargerCalculs`).
    const calculs = await chargerCalculs(depots);
    const depensesDuProfesseur = parProfesseur(calculs.depenses);
    const avecDotation = new Set(calculs.dotations.filter((d) => d.annee === annee).map((d) => d.professeurId));

    const lignes = [];
    for (const professeur of calculs.professeurs) {
      const depensesAnnee = (depensesDuProfesseur.get(professeur._id) ?? [])
        .filter((depense) => depense.annee === annee)
        .sort((a, b) => a.date.localeCompare(b.date));
      if (!professeur.actif && !avecDotation.has(professeur._id) && depensesAnnee.length === 0) continue;

      const solde = soldesDe(calculs, professeur._id)[annee] ?? SOLDE_VIDE;
      lignes.push({
        professeurId: professeur._id,
        nom: professeur.nom,
        prenom: professeur.prenom,
        actif: professeur.actif,
        tranche1: solde.tranche1,
        tranche2: solde.tranche2,
        report: solde.report,
        dotation: solde.dotation,
        depense: solde.depense,
        reverse: solde.reverse,
        restant: solde.restant,
        depenses: depensesAnnee.map(vueDepense),
      });
    }

    const fiche = calculs.fiches.find((f) => f._id === annee) ?? null;
    return {
      annee,
      repartition: vueRepartition(calculs.repartitions.get(annee) ?? calculerRepartition(fiche, [], []), calculs.professeurs),
      lignes,
      totaux: {
        tranche1: sommeDe(lignes, 'tranche1'),
        tranche2: sommeDe(lignes, 'tranche2'),
        dotation: sommeDe(lignes, 'dotation'),
        depense: sommeDe(lignes, 'depense'),
        restant: sommeDe(lignes, 'restant'),
      },
    };
  });
}
