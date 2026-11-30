import { estAnneeValide } from '../domaine/annees.js';
import { erreurIntrouvable, erreurValidation } from '../erreurs.js';
import { chargerCalculs, soldesDe } from './chargement.js';

const SOLDE_VIDE = { tranche1: 0, tranche2: 0, report: 0, dotation: 0, depense: 0, restant: 0 };

/**
 * Où en sont les tranches de l'année : « à saisir » tant que l'école n'a pas ses élèves, « non répartie »
 * tant qu'aucun effectif n'est saisi ;
 * la tranche 2 non répartie s'annonce « en septembre » sur l'année courante seulement.
 */
function etatsDesTranches(repartition, annee, anneeCourante) {
  if (!repartition?.complete) return { tranche1Etat: 'a-saisir', tranche2Etat: 'a-saisir' };
  let tranche2Etat = 'non-repartie';
  if (repartition.tranche2Repartie) tranche2Etat = 'repartie';
  else if (annee === anneeCourante) tranche2Etat = 'en-septembre';
  // Sans aucun effectif de janvier, l'enveloppe 1 n'est versée à personne : « non répartie », pas 0 €.
  const tranche1Etat = repartition.elevesTranche1Total > 0 ? 'repartie' : 'non-repartie';
  return { tranche1Etat, tranche2Etat };
}

/** Un seul refus pour le justificatif : inconnu, mal formé, sans fichier ou appartenant à un collègue. */
const MESSAGE_JUSTIFICATIF_INTROUVABLE = 'Ce justificatif n’existe pas.';

/**
 * Vue d'une dépense pour son propriétaire : ni le chemin disque du justificatif,
 * ni l'identifiant du professeur, qui n'apprendraient rien à qui a le droit de lire.
 * Cette vue est volontairement dupliquée, comme celle de `synthese.js` (sans `professeurId`)
 * et celle de `depenses.js` (la seule à exposer `professeurId` et `annee`) : trois
 * frontières indépendantes, pour qu'élargir l'une n'élargisse jamais l'espace professeur.
 */
function vueDepense(depense) {
  return {
    _id: depense._id,
    date: depense.date,
    libelle: depense.libelle,
    montant: depense.montant,
    document: depense.document ? { nomOrigine: depense.document.nomOrigine } : null,
  };
}

/**
 * Espace professeur, en lecture seule. Le périmètre vient exclusivement de
 * `requete.session.professeurId` : aucune de ces routes ne lit d'identifiant de
 * professeur dans l'adresse, la requête ou le corps, il n'y a donc rien à falsifier.
 * Le contrôle du rôle est fait en amont, par le hook d'autorisation.
 */
export async function routesMonEspace(api, { obtenirDepots, stockage }) {
  const professeurDeLaSession = async (requete) => {
    const professeur = await obtenirDepots().professeurs.parId(requete.session.professeurId);
    if (!professeur) throw erreurIntrouvable('Votre compte n’est rattaché à aucun professeur. Signalez-le au gestionnaire.');
    return professeur;
  };

  api.get('/mon-espace', async (requete) => {
    const depots = obtenirDepots();
    const professeur = await professeurDeLaSession(requete);
    const anneeCourante = (await depots.parametres.lire())?.anneeCourante ?? null;

    let { annee } = requete.query ?? {};
    if (annee === undefined) {
      annee = anneeCourante;
    } else if (!estAnneeValide(annee)) {
      throw erreurValidation('Le paramètre « annee » doit avoir la forme « 2026 ».', { champ: 'annee' });
    }

    // Le partage dépend des effectifs de tous ses collègues et le report de toute son histoire :
    // on charge tout, mais seuls SES montants sortent de cette route (ni effectifs, ni parts d'autrui).
    const calculs = await chargerCalculs(depots);
    const soldes = soldesDe(calculs, professeur._id);
    const solde = soldes[annee] ?? SOLDE_VIDE;
    const depensesAnnee = calculs.depenses
      .filter((depense) => depense.professeurId === professeur._id)
      .filter((depense) => depense.annee === annee)
      .sort((a, b) => a.date.localeCompare(b.date));

    return {
      annee: annee,
      professeur: { nom: professeur.nom, prenom: professeur.prenom },
      tranche1: solde.tranche1,
      tranche2: solde.tranche2,
      ...etatsDesTranches(calculs.repartitions.get(annee), annee, anneeCourante),
      report: solde.report,
      dotation: solde.dotation,
      depense: solde.depense,
      restant: solde.restant,
      // Ses années à lui, pour son sélecteur : `calculerSoldes` les rend triées.
      annees: Object.keys(soldes),
      depenses: depensesAnnee.map(vueDepense),
    };
  });

  api.get('/mon-espace/depenses/:id/document', async (requete, reponse) => {
    const depense = await obtenirDepots().depenses.parId(requete.params.id);
    // La dépense d'un collègue est traitée comme inexistante : un 403 confirmerait
    // qu'elle existe, et le 404 est le même qu'un identifiant inconnu ou mal formé.
    if (!depense || depense.professeurId !== requete.session.professeurId || !depense.document) {
      throw erreurIntrouvable(MESSAGE_JUSTIFICATIF_INTROUVABLE);
    }
    return stockage.servirDocument(reponse, depense.document);
  });
}
