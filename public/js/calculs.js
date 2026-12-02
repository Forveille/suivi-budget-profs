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

/** Les trois taux par élève saisissables : clé de l'API, identifiant du champ, libellé, nom dans une phrase. */
export const CHAMPS_TAUX = Object.freeze([
  { cle: 'tauxParEleve', identifiant: 'taux-par-eleve', label: 'Montant alloué: Part par élève (en euros)', nom: 'le montant alloué par élève' },
  { cle: 'tauxAdministratif', identifiant: 'taux-ecole', label: 'Budget École: Part par élève (en euros)', nom: 'la part de l’école par élève' },
  { cle: 'tauxExtraScolaire', identifiant: 'taux-extra-scolaire', label: 'Budget Extra-scolaire: Part par élève (en euros)', nom: 'l’extra-scolaire par élève' },
]);

/**
 * Lit les trois taux saisis, en centimes. `lire(identifiant)` rend le texte d'un champ.
 * Lève une `Error` lisible si un taux est vide ou illisible : un taux est toujours obligatoire.
 */
export function lireTaux(lire) {
  const taux = {};
  for (const { cle, identifiant, nom } of CHAMPS_TAUX) {
    let valeur;
    try {
      valeur = versCentimes(lire(identifiant));
    } catch {
      throw new Error(`${nom[0].toUpperCase()}${nom.slice(1)} est illisible : saisissez un montant en euros.`);
    }
    if (valeur === null) throw new Error(`Saisissez ${nom}.`);
    taux[cle] = valeur;
  }
  return taux;
}

/**
 * Montant alloué forcé, d'après le champ : le champ affiche le calcul du serveur (`calculAffiche`) ;
 * vide ou égal à ce calcul, il n'impose rien (`null`) ; tout autre montant est un forçage.
 */
export function montantForceSaisi(saisie, calculAffiche) {
  return saisie === null || saisie === calculAffiche ? null : saisie;
}

/**
 * Les lignes [libellé, valeur] du récapitulatif du calcul de l'année, d'après une vue de `vueMontants`
 * (`GET /api/annees/:annee` ou `POST /api/annees/apercu`) : le même texte dans l'administration et la
 * création d'année. Les taux affichés sont ceux de l'année, reçus du serveur : jamais de chiffre en dur.
 */
export function lignesRecapitulatif(v) {
  const euros = (centimes) => (centimes === null ? 'À saisir' : `${enEuros(centimes)} €`);
  const parEleve = (taux) => `nombre d'élèves dans l'école * ${saisieEnEuros(taux)}`;
  const alloue = v.montantAlloueForce === null || v.montantAlloue === null
    ? `${euros(v.montantAlloue)} (${parEleve(v.taux.tauxParEleve)})`
    : `${euros(v.montantAlloue)} (forcé, calcul (${parEleve(v.taux.tauxParEleve)}): ${euros(v.montantCalcule)})`;
  const enveloppe2 = v.enveloppe2 === null ? euros(null) : libelleEnveloppe2(v.enveloppe2, v.reversements);
  return [
    ['Montant alloué', alloue],
    ['Budget École', `${euros(v.administratif)} (${parEleve(v.taux.tauxAdministratif)})`],
    ['Budget Professeurs (à partager en 2 tranches)', `${euros(v.aPartager)} (Montant alloué - Budget École)`],
    ['Tranche 1 (janvier, 75 %)', v.elevesTranche1Total > 0 || v.enveloppe1 === null ? euros(v.enveloppe1) : `${euros(v.enveloppe1)}, non répartie`],
    ['Tranche 2 (septembre, 25 %)', v.tranche2Repartie || v.enveloppe2 === null ? enveloppe2 : `${enveloppe2}, non répartie`],
    ['Budget Extra-scolaire', v.extraScolaire === null ? euros(null) : `${euros(v.extraScolaire)} (${parEleve(v.taux.tauxExtraScolaire)})`],
  ];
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
  const ajouts = reversements.map(({ prenom, nom, montant }) => ` + ${enEuros(montant)} € reversés par ${prenom} ${nom} pour fermeture de classe`);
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
 * « 600,00 € (750,00 € dont 150,00 € reversés à la tranche 2) » : la dotation d'un professeur parti
 * ne compte que ce qu'il a gardé ; le détail n'est dit que s'il a reversé quelque chose.
 */
export function decrireDotation({ dotation, reverse = 0 }) {
  const total = `${enEuros(dotation)} €`;
  return reverse ? `${total} (${enEuros(dotation + reverse)} € dont ${enEuros(reverse)} € reversés à la tranche 2)` : total;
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
 * @param {{ professeurId: string, nom: string, prenom: string }[]} lignes
 * @param {Record<string, { eleves: string }>} saisies par identifiant de professeur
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
    return { professeurId: ligne.professeurId, elevesTranche1 };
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
