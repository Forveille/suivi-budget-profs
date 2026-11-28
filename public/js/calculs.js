// Décisions des écrans d'amorçage et d'administration, sans DOM : testables depuis Node.
import { enCentimes, enEuros } from './commun.js';

const MOIS_AOUT = 7; // getMonth() : janvier = 0
const ZERO_EN_EUROS = /^0+(?:[.,]0{1,2})?$/;

/** L'année scolaire change au 1er août : en juillet on est encore dans celle qui se termine. */
export function anneeScolaireDu(date) {
  const debut = date.getMonth() >= MOIS_AOUT ? date.getFullYear() : date.getFullYear() - 1;
  return `${debut}-${debut + 1}`;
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

/**
 * Une dotation existante change-t-elle (montant et/ou report) ? Un montant vidé ne compte pas :
 * il signifie « ne pas toucher au montant », et ne doit donc pas exiger de motif. Une saisie
 * illisible compte comme un changement de montant.
 * @param {string} saisie montant saisi, en euros
 * @param {{ montantInitial: number, reportActif: boolean }} dotation
 * @param {boolean} reportSaisi état de la case de report
 */
export function dotationChange(saisie, dotation, reportSaisi) {
  if (reportSaisi !== dotation.reportActif) return true;
  try {
    const centimes = versCentimes(saisie);
    return centimes !== null && centimes !== dotation.montantInitial;
  } catch {
    return true;
  }
}

/**
 * Corps du PUT /api/dotations à envoyer pour une ligne, ou `null` si rien n'est à enregistrer.
 * Sans dotation existante, une saisie vide ne crée rien et le report démarre à `false`.
 * Lève une `Error` pour un montant illisible.
 * @param {string} saisie
 * @param {{ montantInitial: number, reportActif: boolean } | undefined} dotation
 * @param {boolean} reportSaisi
 */
export function corpsDotation(saisie, dotation, reportSaisi) {
  const centimes = versCentimes(saisie);
  if (!dotation) return centimes === null ? null : { montantInitial: centimes, reportActif: false };
  const montantInitial = centimes ?? dotation.montantInitial;
  if (montantInitial === dotation.montantInitial && reportSaisi === dotation.reportActif) return null;
  return { montantInitial, reportActif: reportSaisi };
}

/** Le montant saisi diffère-t-il du montant enregistré ? Une saisie illisible compte comme un changement. */
export function montantChange(saisie, montantInitial) {
  try {
    return versCentimes(saisie) !== montantInitial;
  } catch {
    return true;
  }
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

/** « 542,30 € dont 42,30 € reportés » ; la part reportée n'est dite que lorsqu'elle existe. */
export function decrireDotation({ dotation, report }) {
  const total = `${enEuros(dotation)} €`;
  return report === 0 ? total : `${total} dont ${enEuros(report)} € reportés`;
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
 * @param {{ professeurId: string, anneeScolaire: string, date: string, libelle: string, montant: number }} enregistree
 * @param {{ professeurId: string, anneeScolaire: string, date: string, libelle: string, montant: string | number }} saisie
 */
export function champsModifies(enregistree, saisie) {
  const centimes = versCentimes(saisie.montant);
  if (centimes === null) throw new Error('Le montant est obligatoire.');
  const modifications = {};
  for (const champ of ['professeurId', 'anneeScolaire', 'date']) {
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

// ---------------------------------------------------------------- Écran de clôture d'année

/**
 * Dotation totale de l'année suivante, en centimes : le montant saisi, plus le restant si on le reporte.
 * Un restant négatif reporté retranche le dépassement : l'année démarre amputée.
 */
export function dotationTotale(montantInitial, restant, reportActif) {
  return montantInitial + (reportActif ? restant : 0);
}

const nomDe = ({ prenom, nom }) => `${prenom} ${nom}`;

/**
 * Le corps de `POST /api/annees/cloture` : une entrée par professeur affiché, même à montant nul.
 * `reportActif` est le choix de la case, jamais un reliquat : le report est recalculé côté serveur.
 * @param {{ professeurId: string, nom: string, prenom: string }[]} lignes
 * @param {Record<string, { montant: string, reportActif?: boolean }>} saisies par identifiant de professeur
 */
export function construireChoix(lignes, saisies) {
  return lignes.map((ligne) => {
    const saisie = saisies[ligne.professeurId];
    let montantInitial;
    try {
      montantInitial = versCentimes(saisie?.montant);
    } catch {
      throw new Error(`La dotation de ${nomDe(ligne)} est illisible : saisissez un montant en euros, par exemple 700,00.`);
    }
    if (montantInitial === null) throw new Error(`Saisissez la dotation de ${nomDe(ligne)} (0 si elle n’en a pas).`);
    return { professeurId: ligne.professeurId, montantInitial, reportActif: saisie.reportActif === true };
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
