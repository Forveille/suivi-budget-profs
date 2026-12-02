import { anneePrecedente, estAnneeValide } from '../domaine/annees.js';
import { budgetExtraScolaire, calculerRepartition, tauxDe, vueTaux } from '../domaine/repartition.js';
import { erreurValidation } from '../erreurs.js';
import { chargerCalculs, soldesDe } from './chargement.js';
import { centimesRequis, corpsDe, effectifRequis, motifRequis, motifSiNecessaire, tauxSaisis } from './validation.js';

function anneeRequise(valeur, champ = 'annee') {
  if (!estAnneeValide(valeur)) throw erreurValidation(`Le champ « ${champ} » doit être une année de la forme « 2026 ».`, { champ });
  return valeur;
}

function elevesEcoleRequis(valeur) {
  if (!Number.isSafeInteger(valeur) || valeur < 0) {
    throw erreurValidation('Le nombre d’élèves de l’école doit être un nombre entier, positif ou nul.', { champ: 'elevesEcole' });
  }
  return valeur;
}

const montantForceRequis = (valeur) => (valeur === null ? null : centimesRequis(valeur, 'montantAlloueForce'));

/** Taux d'une nouvelle fiche : ceux de l'année précédente, sinon les taux par défaut. */
async function tauxPour(depots, annee) {
  const precedente = await depots.annees.lire(anneePrecedente(annee));
  return tauxDe(precedente);
}

/** Les restes reversés à la tranche 2, avec le nom de qui les a laissés. */
export function vueReversements(repartition, professeurs) {
  const parId = new Map(professeurs.map((p) => [p._id, p]));
  return repartition.reversements.map(({ professeurId, montant }) => ({
    professeurId,
    nom: parId.get(professeurId)?.nom ?? null,
    prenom: parId.get(professeurId)?.prenom ?? null,
    montant,
  }));
}

/** Les montants de l'année, sans les parts individuelles. */
function vueMontants(fiche, repartition, professeurs) {
  return {
    elevesEcole: fiche?.elevesEcole ?? null,
    montantAlloueForce: fiche?.montantAlloueForce ?? null,
    /** Taux par élève appliqués à l'année (centimes), pour que l'affichage ne les écrive jamais en dur. */
    taux: vueTaux(fiche),
    montantCalcule: repartition.montantCalcule,
    montantAlloue: repartition.montantAlloue,
    administratif: repartition.administratif,
    /** Budget à part, hors du montant alloué : il n'entre dans aucun des montants ci-dessous. */
    extraScolaire: budgetExtraScolaire(fiche),
    aPartager: repartition.aPartager,
    enveloppe1: repartition.enveloppe1,
    enveloppe2: repartition.enveloppe2,
    reverse: repartition.reverse,
    reversements: vueReversements(repartition, professeurs),
    enveloppe2Totale: repartition.enveloppe2Totale,
    elevesTranche1Total: repartition.elevesTranche1Total,
    elevesTranche2Total: repartition.elevesTranche2Total,
    complete: repartition.complete,
    tranche2Repartie: repartition.tranche2Repartie,
  };
}

/**
 * Vue complète d'une année : montants, puis une ligne par professeur actif ou portant une
 * dotation sur l'année, avec ses effectifs, ses parts et sa dotation totale.
 */
export async function vueAnnee(depots, annee) {
  const calculs = await chargerCalculs(depots);
  const fiche = calculs.fiches.find((f) => f._id === annee) ?? null;
  const repartition = calculs.repartitions.get(annee) ?? calculerRepartition(fiche, [], []);
  const dotationsAnnee = new Map(calculs.dotations.filter((d) => d.annee === annee).map((d) => [d.professeurId, d]));
  const lignes = calculs.professeurs
    .filter((professeur) => professeur.actif || dotationsAnnee.has(professeur._id))
    .map((professeur) => {
      const dotation = dotationsAnnee.get(professeur._id);
      const solde = soldesDe(calculs, professeur._id)[annee];
      return {
        professeurId: professeur._id,
        nom: professeur.nom,
        prenom: professeur.prenom,
        actif: professeur.actif === true,
        aUneDotation: dotation !== undefined,
        elevesTranche1: dotation?.elevesTranche1 ?? null,
        elevesTranche2: dotation?.elevesTranche2 ?? null,
        part1: dotation?.part1 ?? 0,
        part2: dotation?.part2 ?? 0,
        dotation: solde?.dotation ?? 0,
        reverse: solde?.reverse ?? 0,
        // Ce qui serait reversé s'il partait maintenant : son restant hors tranche 2, jamais négatif.
        resteAReverser: solde ? Math.max(0, solde.restant - solde.tranche2) : 0,
      };
    });
  return { annee, ...vueMontants(fiche, repartition, calculs.professeurs), lignes };
}

/**
 * Routes de la fiche d'année (gestionnaire seul : le contrôle d'accès est fait par le hook
 * d'autorisation). Les montants ne se saisissent pas : seuls les effectifs, le nombre
 * d'élèves de l'école et, à défaut du calcul, le montant alloué.
 */
export async function routesFiches(api, { obtenirDepots }) {
  api.post('/annees/apercu', async (requete) => {
    const depots = obtenirDepots();
    const corps = corpsDe(requete);
    const annee = anneeRequise(corps.annee);
    const elevesEcole = elevesEcoleRequis(corps.elevesEcole);
    const montantAlloueForce = montantForceRequis(corps.montantAlloueForce ?? null);
    const saisis = tauxSaisis(corps);
    if (!Array.isArray(corps.effectifs)) throw erreurValidation('« effectifs » doit être une liste.', { champ: 'effectifs' });
    const effectifs = corps.effectifs.map((e) => ({
      professeurId: String(e?.professeurId ?? ''),
      elevesTranche1: effectifRequis(e?.elevesTranche1 ?? null, 'elevesTranche1'),
      elevesTranche2: effectifRequis(e?.elevesTranche2 ?? null, 'elevesTranche2'),
    }));

    const existante = await depots.annees.lire(annee);
    const taux = { ...(existante ? tauxDe(existante) : await tauxPour(depots, annee)), ...saisis };
    const fiche = { _id: annee, elevesEcole, montantAlloueForce, ...taux };
    // Les professeurs partis dans l'année sont marqués en base : l'aperçu reprend leur reste à reverser.
    const depensesAnnee = await depots.depenses.lister({ annee });
    for (const stockee of await depots.dotations.listerParAnnee(annee)) {
      if (stockee.parti !== true) continue;
      const depense = depensesAnnee.filter((d) => d.professeurId === stockee.professeurId).reduce((s, d) => s + d.montant, 0);
      const effectif = effectifs.find((e) => e.professeurId === stockee.professeurId);
      if (effectif) Object.assign(effectif, { parti: true, depense });
      else effectifs.push({ professeurId: stockee.professeurId, elevesTranche1: stockee.elevesTranche1 ?? null, elevesTranche2: null, parti: true, depense });
    }
    const professeurs = await depots.professeurs.lister();
    const repartition = calculerRepartition(fiche, effectifs, professeurs.map((p) => p._id));
    const parId = new Map(professeurs.map((p) => [p._id, p]));
    const lignes = [...repartition.parts.entries()].map(([professeurId, { part1, part2 }]) => {
      const effectif = effectifs.find((e) => e.professeurId === professeurId);
      return {
        professeurId,
        nom: parId.get(professeurId)?.nom ?? null,
        prenom: parId.get(professeurId)?.prenom ?? null,
        elevesTranche1: effectif.elevesTranche1,
        elevesTranche2: effectif.elevesTranche2,
        part1,
        part2,
      };
    });
    return { annee, ...vueMontants(fiche, repartition, professeurs), lignes };
  });

  api.get('/annees/:annee', async (requete) => vueAnnee(obtenirDepots(), anneeRequise(requete.params.annee)));

  api.put('/annees/:annee', async (requete) => {
    const depots = obtenirDepots();
    const annee = anneeRequise(requete.params.annee);
    const corps = corpsDe(requete);
    const champs = {};
    if (corps.elevesEcole !== undefined) champs.elevesEcole = elevesEcoleRequis(corps.elevesEcole);
    if (corps.montantAlloueForce !== undefined) champs.montantAlloueForce = montantForceRequis(corps.montantAlloueForce);
    Object.assign(champs, tauxSaisis(corps));

    const existante = await depots.annees.lire(annee);
    if (!existante) {
      const fiche = {
        _id: annee,
        elevesEcole: champs.elevesEcole ?? null,
        montantAlloueForce: champs.montantAlloueForce ?? null,
        ...(await tauxPour(depots, annee)),
        ...tauxSaisis(champs),
        modifications: [],
        creeLe: new Date(),
      };
      calculerRepartition(fiche, [], []);
      await depots.annees.creer(fiche);
      return vueAnnee(depots, annee);
    }

    // Valide le résultat avant d'écrire : un montant alloué (forcé ou calculé) sous la part de l'école est refusé.
    calculerRepartition({ ...existante, ...champs }, [], []);
    const motif = motifSiNecessaire(existante, champs, corps.motif);
    await depots.annees.modifier(annee, champs, motif);
    return vueAnnee(depots, annee);
  });

  api.put('/annees/:annee/tranche2', async (requete) => {
    const depots = obtenirDepots();
    const annee = anneeRequise(requete.params.annee);
    const corps = corpsDe(requete);
    if (!Array.isArray(corps.effectifs) || !corps.effectifs.every((e) => e !== null && typeof e === 'object' && !Array.isArray(e))) {
      throw erreurValidation('« effectifs » doit être une liste d’objets, un par professeur.', { champ: 'effectifs' });
    }

    // Tout est validé avant la première écriture : la saisie de septembre passe en bloc ou pas du tout.
    const professeurs = new Map((await depots.professeurs.lister()).map((p) => [p._id, p]));
    const existantes = new Map((await depots.dotations.listerParAnnee(annee)).map((d) => [d.professeurId, d]));
    const dejaVus = new Set();
    const saisies = corps.effectifs.map(({ professeurId, elevesTranche2 }) => {
      const professeur = professeurs.get(professeurId);
      if (!professeur || dejaVus.has(professeurId)) {
        throw erreurValidation('Chaque effectif doit désigner un professeur existant et distinct.', { champ: 'effectifs', professeurId });
      }
      dejaVus.add(professeurId);
      effectifRequis(elevesTranche2, 'elevesTranche2');
      if (!professeur.actif && elevesTranche2 !== null) {
        throw erreurValidation(`${professeur.prenom} ${professeur.nom} est désactivé : pas de tranche 2.`, { champ: 'elevesTranche2', professeurId });
      }
      return { professeurId, elevesTranche2, existante: existantes.get(professeurId) };
    });
    const motifExige = saisies.some(({ existante, elevesTranche2 }) => (existante?.elevesTranche2 ?? null) !== null && existante.elevesTranche2 !== elevesTranche2);
    const motif = motifExige ? motifRequis(corps.motif) : motifSiNecessaire(null, {}, corps.motif);

    for (const { professeurId, elevesTranche2, existante } of saisies) {
      if (existante) {
        await depots.dotations.modifier(professeurId, annee, { elevesTranche2 }, motif);
      } else {
        await depots.dotations.enregistrer({ professeurId, annee, elevesTranche1: null, elevesTranche2, modifications: [], creeLe: new Date() });
      }
    }
    return vueAnnee(depots, annee);
  });
}
