// Décisions des écrans, sans DOM : testables depuis Node.
import { enCentimes, enEuros } from './commun.js';

const ZERO_EN_EUROS = /^0+(?:[.,]0{1,2})?$/;

/** L'année civile de la date. */
export function anneeDu(date) {
  return String(date.getFullYear());
}

/**
 * Saisie en euros → centimes. Zéro est admis (une dotation à 0 est légitime), pas dans `enCentimes`.
 * Rend `null` pour une saisie vide ; lève une `Error` pour une saisie illisible.
 */
export function versCentimes(saisie) {
  const texte = String(saisie ?? '').trim();
  if (texte === '') return null;
  return ZERO_EN_EUROS.test(texte) ? 0 : enCentimes(texte);
}

/** Centimes → valeur d'un champ de saisie en euros (« 1250.5 » → jamais de flottant : calcul sur les entiers). */
export function saisieEnEuros(centimes) {
  return enEuros(centimes).replace(/\s/g, '').replace(',', '.');
}

// ---------------------------------------------------------------- Effectifs et tranches

const ENTIER = /^\d+$/;

/** Saisie d'un nombre d'élèves : vide → `null` (non saisi) ; sinon un entier positif ou nul, ou une `Error`. */
export function lireEffectif(saisie) {
  const texte = String(saisie ?? '').trim();
  if (texte === '') return null;
  if (!ENTIER.test(texte) || !Number.isSafeInteger(Number(texte))) throw new Error('Nombre d’élèves invalide : saisissez un nombre entier.');
  return Number(texte);
}

/** « 138 élèves répartis pour 140 dans l’école », ou `null` si les effectifs couvrent l'école (ou si elle n'a pas d'élèves saisis). */
export function ecartEffectifs(total, elevesEcole) {
  if (elevesEcole === null || elevesEcole === undefined || total === elevesEcole) return null;
  return `${total} élèves répartis pour ${elevesEcole} dans l’école`;
}

const LIBELLES_TRANCHE2 = { 'en-septembre': 'En septembre', 'non-repartie': 'Non répartie', 'a-saisir': 'À saisir' };

/** Ce qu'affiche la case « Tranche 2 » : son montant une fois répartie, sinon où elle en est. */
export function libelleTranche2(etat, montant) {
  return LIBELLES_TRANCHE2[etat] ?? `${enEuros(montant)} €`;
}

/**
 * Le motif est-il obligatoire ? Même règle que le serveur : seulement si une valeur déjà saisie
 * (non nulle) change ; remplir une valeur vide n'en demande pas. Seuls les champs de `saisie` comptent.
 * @param {Record<string, unknown>} enregistre valeurs enregistrées
 * @param {Record<string, unknown>} saisie valeurs saisies
 */
export function motifExige(enregistre, saisie) {
  return Object.entries(saisie).some(([champ, valeur]) => (enregistre[champ] ?? null) !== null && enregistre[champ] !== valeur);
}

/**
 * Libellé et aide du champ « Motif », selon qu'il est obligatoire : dans un mg-form à un seul champ,
 * mg-components n'affiche pas d'astérisque, l'obligation doit donc se lire sur le champ lui-même.
 */
export function libellesMotif(exige, aideParDefaut) {
  return exige
    ? { label: 'Motif (obligatoire)', aide: 'Une valeur déjà saisie a changé : indiquez pourquoi.' }
    : { label: 'Motif', aide: aideParDefaut };
}

/**
 * L'effet d'une désactivation, annoncé avant confirmation : sa tranche 2 et son reste de l'année
 * rejoignent la tranche 2 des autres. `null` s'il n'a ni l'un ni l'autre.
 * @param {number} part2 sa part de tranche 2 (centimes)
 * @param {number} reste ce qui lui reste hors tranche 2 (centimes, jamais négatif)
 * @param {number} autres professeurs actifs qui ont déjà une tranche 2
 */
export function phraseDesactivation(part2, reste, autres) {
  const sujets = [];
  if (part2) sujets.push(`sa tranche 2 de ${enEuros(part2)} €`);
  if (reste) sujets.push(`son reste de ${enEuros(reste)} €`);
  if (sujets.length === 0) return null;
  const sujet = sujets.join(' et ');
  const debut = sujet[0].toUpperCase() + sujet.slice(1);
  // Accord : « tranche » au féminin, « reste » au masculin, les deux ensemble au pluriel.
  const accord = sujets.length === 2 ? 's' : part2 ? 'e' : '';
  const verbe = sujets.length === 2 ? 'seront' : 'sera';
  if (autres === 0) return `${debut} ${verbe} ajouté${accord} à la tranche 2, partagée en septembre entre les professeurs actifs.`;
  if (autres === 1) return `${debut} ${verbe} reversé${accord} à l’autre professeur.`;
  return `${debut} ${verbe} repartagé${accord} entre les ${autres} autres professeurs.`;
}

/** « 1 400,00 € + 150,00 € reversés par Paul Durand » : les 25 %, puis chaque reste d'un professeur parti. */
export function libelleEnveloppe2(enveloppe2, reversements) {
  const ajouts = reversements.map(({ prenom, nom, montant }) => ` + ${enEuros(montant)} € reversés par ${prenom} ${nom}`);
  return `${enEuros(enveloppe2)} €${ajouts.join('')}`;
}

// ---------------------------------------------------------------- Écran de saisie d'une dépense

/** Date locale au format `AAAA-MM-JJ` (pas `toISOString`, qui est en UTC et donne hier après minuit local). */
export function dateDuJour(date) {
  const deuxChiffres = (nombre) => String(nombre).padStart(2, '0');
  return `${date.getFullYear()}-${deuxChiffres(date.getMonth() + 1)}-${deuxChiffres(date.getDate())}`;
}

/** Pas de ligne de synthèse, ou une dotation nulle : l'année n'a rien à offrir à ce professeur. */
export function sansDotation(ligne) {
  return !ligne || ligne.dotation === 0;
}

/**
 * « 542,30 € dont 42,30 € reportés » ; la part reportée, et le reste reversé à la tranche 2 par un
 * professeur parti, ne sont dits que lorsqu'ils existent.
 */
export function decrireDotation({ dotation, report, reverse = 0 }) {
  const details = [];
  if (report) details.push(`${enEuros(report)} € reportés`);
  if (reverse) details.push(`${enEuros(reverse)} € reversés à la tranche 2`);
  const total = `${enEuros(dotation)} €`;
  return details.length === 0 ? total : `${total} dont ${details.join(' et ')}`;
}

/** Le montant saisi (en euros) dépasse-t-il le restant (en centimes) ? Une saisie vide ou illisible n'avertit pas. */
export function depasseLeRestant(saisie, restant) {
  try {
    const centimes = versCentimes(saisie);
    return centimes !== null && centimes > restant;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- Écran de vue d'ensemble

/** L'année n'est pas la courante : corriger là, c'est corriger le passé. Sans année courante connue, rien à signaler. */
export function horsAnneeCourante(annee, anneeCourante) {
  return Boolean(anneeCourante) && annee !== anneeCourante;
}

/** Une écriture sur une autre année que la courante (d'origine ou de destination) recalcule les reports suivants. */
export function reportPeutChanger(anneeCourante, ...annees) {
  return annees.some((annee) => horsAnneeCourante(annee, anneeCourante));
}

/**
 * Compare la saisie du formulaire de modification à la dépense enregistrée : le `PUT` est partiel,
 * on n'envoie que ce qui change. La saisie porte le montant en euros ; le résultat, en centimes.
 * @param {{ professeurId: string, annee: string, date: string, libelle: string, montant: number }} enregistree
 * @param {{ professeurId: string, annee: string, date: string, libelle: string, montant: string | number }} saisie
 */
export function champsModifies(enregistree, saisie) {
  const centimes = versCentimes(saisie.montant);
  if (centimes === null) throw new Error('Le montant est obligatoire.');
  const modifications = {};
  for (const champ of ['professeurId', 'annee', 'date']) {
    if (saisie[champ] !== enregistree[champ]) modifications[champ] = saisie[champ];
  }
  const libelle = String(saisie.libelle ?? '').trim();
  if (libelle !== enregistree.libelle) modifications.libelle = libelle;
  if (centimes !== enregistree.montant) modifications.montant = centimes;
  return modifications;
}

/**
 * Désigne une dépense au lecteur d'écran : le montant et le rang parmi celles du professeur distinguent
 * même deux doublons (le cas que l'écran sert à corriger).
 */
export function designerDepense({ libelle, date, montant }, nomProfesseur, rang, total) {
  return `la dépense « ${libelle} » du ${date}, ${enEuros(montant)} €, de ${nomProfesseur} (${rang} sur ${total})`;
}

// ---------------------------------------------------------------- Écran de création de l'année suivante

const nomDe = ({ prenom, nom }) => `${prenom} ${nom}`;

/**
 * Les choix de `POST /api/annees/cloture` : une entrée par professeur affiché, effectif vide compris.
 * `reportActif` est le choix de la case, jamais un reliquat : le report est recalculé côté serveur.
 * @param {{ professeurId: string, nom: string, prenom: string }[]} lignes
 * @param {Record<string, { eleves: string, reportActif?: boolean }>} saisies par identifiant de professeur
 */
export function construireChoix(lignes, saisies) {
  return lignes.map((ligne) => {
    const saisie = saisies[ligne.professeurId];
    let elevesTranche1;
    try {
      elevesTranche1 = lireEffectif(saisie?.eleves);
    } catch {
      throw new Error(`Le nombre d’élèves de ${nomDe(ligne)} est illisible : saisissez un nombre entier.`);
    }
    return { professeurId: ligne.professeurId, elevesTranche1, reportActif: saisie?.reportActif === true };
  });
}

/** Des identifiants de professeurs en noms lisibles ; un identifiant absent de l'écran ne se devine pas. */
export function nommerProfesseurs(identifiants, lignes) {
  const noms = new Map(lignes.map((ligne) => [ligne.professeurId, nomDe(ligne)]));
  return identifiants.map((identifiant) => noms.get(identifiant) ?? 'un professeur inconnu');
}

// ---------------------------------------------------------------- Écran « Mon espace » du professeur

/** « Bonjour Claire Martin » : le professeur voit son nom, preuve qu'il regarde bien son espace. */
export function salutation({ prenom, nom }) {
  return `Bonjour ${prenom} ${nom}`;
}

/** Adresse de téléchargement du justificatif d'une dépense du professeur connecté. */
export function lienDocument(depenseId) {
  return `/api/mon-espace/depenses/${encodeURIComponent(depenseId)}/document`;
}

/**
 * Les années du sélecteur : celles du professeur (seule source autorisée), plus l'année affichée si elle
 * n'en fait pas partie, pour que le sélecteur ne mente pas. Aucune année du professeur : aucun sélecteur.
 */
export function anneesProposees(annees, anneeAffichee) {
  if (annees.length === 0) return [];
  const toutes = anneeAffichee && !annees.includes(anneeAffichee) ? [...annees, anneeAffichee] : annees;
  return [...toutes].sort();
}

/** Un restant négatif (dépassement de la dotation) s'affiche en couleur d'alerte. */
export function restantEnAlerte(restant) {
  return restant < 0;
}
