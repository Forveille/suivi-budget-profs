import { ObjectId } from 'mongodb';
import fastifyMultipart from '@fastify/multipart';
import { tauxDe } from '../domaine/repartition.js';
import { erreurIntrouvable } from '../erreurs.js';
import {
  OPTIONS_MULTIPART, anneeRequise, centimesStrictementPositifs, dateIsoRequise, libelleRequis, lireCorps, rebutSansMasquer, vueDocument,
} from './saisie-depense.js';

function vueDepense(depense) {
  return {
    _id: depense._id,
    annee: depense.annee,
    date: depense.date,
    libelle: depense.libelle,
    montant: depense.montant,
    document: vueDocument(depense.document),
  };
}

/**
 * Routes d'un budget à part (voir `BUDGETS`) : ses dépenses, imputées sur son budget de l'année.
 * Gestionnaire seul (hook d'autorisation). Rien ici ne touche à l'argent des professeurs.
 * @param {{ prefixe: string, depot: string, cleTaux: string, budgetDe: (fiche: object | null) => number | null, introuvable: string }} budget
 */
export async function routesBudgetAPart(api, { obtenirDepots, stockage, budget: { prefixe, depot: nomDepot, cleTaux, budgetDe, introuvable } }) {
  await api.register(fastifyMultipart, OPTIONS_MULTIPART);
  const depot = () => obtenirDepots()[nomDepot];
  const rebut = (requete, cheminRelatif) => rebutSansMasquer(stockage, requete, cheminRelatif);

  async function depenseOu404(id) {
    const depense = await depot().parId(id);
    if (!depense) throw erreurIntrouvable(introuvable);
    return depense;
  }

  api.get(`/${prefixe}`, async (requete) => {
    const demandee = requete.query?.annee;
    const annee = demandee === undefined ? (await obtenirDepots().parametres.lire())?.anneeCourante ?? null : anneeRequise(demandee);
    if (!annee) return { annee: null, budget: null, taux: null, depense: 0, reste: null, depenses: [] };
    const [fiche, depenses] = await Promise.all([obtenirDepots().annees.lire(annee), depot().lister({ annee })]);
    const budget = budgetDe(fiche);
    const depense = depenses.reduce((somme, d) => somme + d.montant, 0);
    const taux = fiche ? tauxDe(fiche)[cleTaux] : null;
    return { annee, budget, taux, depense, reste: budget === null ? null : budget - depense, depenses: depenses.map(vueDepense) };
  });

  api.post(`/${prefixe}/depenses`, async (requete, reponse) => {
    const { champs, fichier } = await lireCorps(requete);
    const depense = {
      annee: anneeRequise(champs.get('annee')),
      date: dateIsoRequise(champs.get('date')),
      libelle: libelleRequis(champs.get('libelle')),
      montant: centimesStrictementPositifs(champs.get('montant')),
      document: null,
    };
    // Tout est validé : seulement maintenant le fichier touche le disque.
    const _id = new ObjectId();
    if (fichier) depense.document = await stockage.enregistrerDocument({ ...fichier, annee: depense.annee, idDepense: String(_id) });
    try {
      return reponse.code(201).send(vueDepense(await depot().creer({ _id, ...depense })));
    } catch (erreur) {
      if (depense.document) await rebut(requete, depense.document.cheminRelatif);
      throw erreur;
    }
  });

  api.put(`/${prefixe}/depenses/:id`, async (requete) => {
    const existante = await depenseOu404(requete.params.id);
    const { champs, fichier } = await lireCorps(requete);
    const modifications = {};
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
      nouveau = await stockage.enregistrerDocument({ ...fichier, annee, idDepense: existante._id });
      modifications.document = nouveau;
    } else if (ancien && annee !== existante.annee) {
      modifications.document = { ...ancien, cheminRelatif: await stockage.deplacerVersAnnee(ancien.cheminRelatif, annee) };
      deplace = true;
    }

    let modifiee;
    try {
      modifiee = Object.keys(modifications).length > 0 ? await depot().modifier(existante._id, modifications) : existante;
    } catch (erreur) {
      if (nouveau) await rebut(requete, nouveau.cheminRelatif);
      else if (deplace) {
        await stockage.deplacerVersAnnee(modifications.document.cheminRelatif, existante.annee)
          .catch((echec) => requete.log.error({ err: echec }, 'Justificatif à replacer à la main'));
      }
      throw erreur;
    }
    if (nouveau && ancien) await rebut(requete, ancien.cheminRelatif);
    return vueDepense(modifiee);
  });

  api.delete(`/${prefixe}/depenses/:id`, async (requete, reponse) => {
    const existante = await depenseOu404(requete.params.id);
    // La base d'abord : si le rebut échoue ensuite, le fichier reste en place, rien n'est perdu.
    await depot().supprimer(existante._id);
    if (existante.document) await rebut(requete, existante.document.cheminRelatif);
    return reponse.code(204).send();
  });

  api.get(`/${prefixe}/depenses/:id/document`, async (requete, reponse) => {
    const depense = await depenseOu404(requete.params.id);
    if (!depense.document) throw erreurIntrouvable('Cette dépense n’a pas de justificatif.');
    return stockage.servirDocument(reponse, depense.document, { apercu: requete.query?.apercu === '1' });
  });
}
