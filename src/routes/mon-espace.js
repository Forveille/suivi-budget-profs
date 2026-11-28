import { estAnneeValide } from '../domaine/annees.js';
import { calculerSoldes } from '../domaine/soldes.js';
import { erreurIntrouvable, erreurValidation } from '../erreurs.js';

const SOLDE_VIDE = { montantInitial: 0, report: 0, dotation: 0, depense: 0, restant: 0 };

/** Un seul refus pour le justificatif : inconnu, mal formé, sans fichier ou appartenant à un collègue. */
const MESSAGE_JUSTIFICATIF_INTROUVABLE = 'Ce justificatif n’existe pas.';

/**
 * Vue d'une dépense pour son propriétaire : ni le chemin disque du justificatif,
 * ni l'identifiant du professeur, qui n'apprendraient rien à qui a le droit de lire.
 * Cette vue est volontairement dupliquée, comme celle de `synthese.js` (sans `professeurId`)
 * et celle de `depenses.js` (la seule à exposer `professeurId` et `anneeScolaire`) : trois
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
    const { dotations, depenses, parametres } = obtenirDepots();
    const professeur = await professeurDeLaSession(requete);

    let { annee } = requete.query ?? {};
    if (annee === undefined) {
      annee = (await parametres.lire())?.anneeScolaireCourante ?? null;
    } else if (!estAnneeValide(annee)) {
      throw erreurValidation('Le paramètre « annee » doit avoir la forme « 2026-2027 ».', { champ: 'annee' });
    }

    // Toute son histoire, et la sienne seule : le report d'une année est le restant
    // réel de la précédente, récursivement, donc une seule année ne suffirait pas.
    const [sesDotations, sesDepenses] = await Promise.all([
      dotations.listerParProfesseur(professeur._id),
      depenses.listerParProfesseur(professeur._id),
    ]);
    const soldes = calculerSoldes(sesDotations, sesDepenses);
    const solde = soldes[annee] ?? SOLDE_VIDE;
    const depensesAnnee = sesDepenses
      .filter((depense) => depense.anneeScolaire === annee)
      .sort((a, b) => a.date.localeCompare(b.date));

    return {
      anneeScolaire: annee,
      professeur: { nom: professeur.nom, prenom: professeur.prenom },
      montantInitial: solde.montantInitial,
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
