import { ObjectId } from 'mongodb';
import fastifyMultipart from '@fastify/multipart';
import { estAnneeValide } from '../domaine/annees.js';
import { erreurIntrouvable, erreurValidation } from '../erreurs.js';
import {
  OPTIONS_MULTIPART, anneeRequise, centimesStrictementPositifs, dateIsoRequise, libelleRequis, lireCorps, rebutSansMasquer as rebut, vueDocument,
} from './saisie-depense.js';

/** Vue d'une dépense : le chemin disque du justificatif n'en sort jamais. */
function vueDepense(depense) {
  return {
    _id: depense._id,
    professeurId: depense.professeurId,
    annee: depense.annee,
    date: depense.date,
    libelle: depense.libelle,
    montant: depense.montant,
    document: vueDocument(depense.document),
  };
}

/**
 * Routes des dépenses (gestionnaire seul : le contrôle d'accès est fait par le
 * hook d'autorisation). Les montants circulent en centimes entiers.
 */
export async function routesDepenses(api, { obtenirDepots, stockage }) {
  await api.register(fastifyMultipart, OPTIONS_MULTIPART);

  async function professeurExistant(valeur) {
    const professeur = typeof valeur === 'string' ? await obtenirDepots().professeurs.parId(valeur) : null;
    if (!professeur) throw erreurValidation('Le professeur indiqué n’existe pas.', { champ: 'professeurId' });
    return professeur._id;
  }

  async function depenseOu404(id) {
    const depense = await obtenirDepots().depenses.parId(id);
    if (!depense) throw erreurIntrouvable('Cette dépense n’existe pas.');
    return depense;
  }

  const rebutSansMasquer = (requete, cheminRelatif) => rebut(stockage, requete, cheminRelatif);

  api.get('/depenses', async (requete) => {
    const { professeurId } = requete.query ?? {};
    let { annee } = requete.query ?? {};
    // Comme GET /api/dotations : sans « annee », l'année courante. Sans paramètre en base, rien à lister.
    if (annee === undefined) {
      annee = (await obtenirDepots().parametres.lire())?.anneeCourante;
      if (!annee) return [];
    } else if (!estAnneeValide(annee)) {
      throw erreurValidation('Le paramètre « annee » doit avoir la forme « 2026 ».', { champ: 'annee' });
    }
    if (professeurId !== undefined && typeof professeurId !== 'string') {
      throw erreurValidation('Le paramètre « professeurId » est invalide.', { champ: 'professeurId' });
    }
    return (await obtenirDepots().depenses.lister({ annee, professeurId })).map(vueDepense);
  });

  api.post('/depenses', async (requete, reponse) => {
    const { champs, fichier } = await lireCorps(requete);
    const depense = {
      professeurId: await professeurExistant(champs.get('professeurId')),
      annee: anneeRequise(champs.get('annee')),
      date: dateIsoRequise(champs.get('date')),
      libelle: libelleRequis(champs.get('libelle')),
      montant: centimesStrictementPositifs(champs.get('montant')),
      document: null,
    };

    // Tout est validé : seulement maintenant le fichier touche le disque. Le
    // nom du fichier porte l'identifiant, fixé d'avance pour que la base le reprenne.
    const _id = new ObjectId();
    if (fichier) {
      depense.document = await stockage.enregistrerDocument({ ...fichier, annee: depense.annee, idDepense: String(_id) });
    }
    try {
      const creee = await obtenirDepots().depenses.creer({ _id, ...depense });
      return reponse.code(201).send(vueDepense(creee));
    } catch (erreur) {
      if (depense.document) await rebutSansMasquer(requete, depense.document.cheminRelatif);
      throw erreur;
    }
  });

  api.put('/depenses/:id', async (requete) => {
    const existante = await depenseOu404(requete.params.id);
    const { champs, fichier } = await lireCorps(requete);

    const modifications = {};
    if (champs.has('professeurId')) modifications.professeurId = await professeurExistant(champs.get('professeurId'));
    if (champs.has('annee')) modifications.annee = anneeRequise(champs.get('annee'));
    if (champs.has('date')) modifications.date = dateIsoRequise(champs.get('date'));
    if (champs.has('libelle')) modifications.libelle = libelleRequis(champs.get('libelle'));
    if (champs.has('montant')) modifications.montant = centimesStrictementPositifs(champs.get('montant'));

    const annee = modifications.annee ?? existante.annee;
    const ancien = existante.document;
    let nouveau = null;
    let deplace = false;

    // Le disque d'abord, la base ensuite : en cas d'échec de la base, on défait le disque.
    if (fichier) {
      nouveau = await stockage.enregistrerDocument({ ...fichier, annee: annee, idDepense: existante._id });
      modifications.document = nouveau;
    } else if (ancien && annee !== existante.annee) {
      const cheminRelatif = await stockage.deplacerVersAnnee(ancien.cheminRelatif, annee);
      deplace = true;
      modifications.document = { ...ancien, cheminRelatif };
    }

    let modifiee;
    try {
      modifiee = Object.keys(modifications).length > 0
        ? await obtenirDepots().depenses.modifier(existante._id, modifications)
        : existante;
    } catch (erreur) {
      if (nouveau) {
        await rebutSansMasquer(requete, nouveau.cheminRelatif);
      } else if (deplace) {
        await stockage.deplacerVersAnnee(modifications.document.cheminRelatif, existante.annee)
          .catch((echec) => requete.log.error({ err: echec }, 'Justificatif à replacer à la main'));
      }
      throw erreur;
    }
    if (nouveau && ancien) await rebutSansMasquer(requete, ancien.cheminRelatif);
    return vueDepense(modifiee);
  });

  api.delete('/depenses/:id', async (requete, reponse) => {
    const existante = await depenseOu404(requete.params.id);
    // La base d'abord : si le rebut échoue ensuite, le fichier reste en place, rien n'est perdu.
    await obtenirDepots().depenses.supprimer(existante._id);
    if (existante.document) await rebutSansMasquer(requete, existante.document.cheminRelatif);
    return reponse.code(204).send();
  });

  api.get('/depenses/:id/document', async (requete, reponse) => {
    const depense = await depenseOu404(requete.params.id);
    if (!depense.document) throw erreurIntrouvable('Cette dépense n’a pas de justificatif.');
    return stockage.servirDocument(reponse, depense.document, { apercu: requete.query?.apercu === '1' });
  });
}
