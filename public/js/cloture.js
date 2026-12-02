import { appel } from './api.js';
import { afficherErreur, afficherMessage, afficherNavigation, creer, effacerMessages, enEuros, exigerRole } from './commun.js';
import { CHAMPS_TAUX, construireChoix, ecartEffectifs, lignesRecapitulatif, lireEffectif, lireTaux, montantForceSaisi, nommerProfesseurs, saisieEnEuros, versCentimes } from './calculs.js';

const moi = await exigerRole('administrateur');
afficherNavigation('cloture', moi);

const par = (id) => document.getElementById(id);
const ouvrir = (modal) => modal.setAttribute('open', '');
const fermer = (modal) => modal.removeAttribute('open');
const euros = (centimes) => `${enEuros(centimes)} €`;
const pluriel = (nombre, mot) => `${nombre} ${mot}${nombre > 1 ? 's' : ''}`;
const modal = par('modal-cloture');
const zoneMessagesModal = par('messages-cloture');
const nomComplet = (ligne) => `${ligne.prenom} ${ligne.nom}`;
const lireValeur = (champ) => (champ.value === null || champ.value === undefined ? '' : String(champ.value));

/** Préparation reçue de `GET /api/annees/cloture` ; `null` tant que l'écran n'est pas prêt, ou une fois l'année créée. */
let preparation = null;
/** Les contrôles de chaque ligne, par identifiant de professeur : la saisie est lue sur eux, jamais recopiée. */
let controles = new Map();
/** Les cellules de l'aperçu, par identifiant de professeur. */
let apercus = new Map();
/** Les cellules de la ligne Total : élèves et tranche 1, tirés de l'aperçu du serveur. */
let totalEleves = creer('span', {}, '—');
let totalTranche1 = creer('span', {}, '—');
let champEleves = null;
let champMontant = null;
/** Le montant calculé que le champ « Montant alloué » affiche (centimes) ; `null` avant le premier aperçu. */
let montantCalculeAffiche = null;
/** Les champs des trois taux par élève, par identifiant. */
let champsTaux = new Map();
/** Vrai de l'envoi jusqu'à sa réponse : un second clic sur « Créer » ne lance pas une seconde création. */
let envoiEnCours = false;
/** Numéro de la dernière demande d'aperçu : une réponse plus ancienne est ignorée. */
let demandeApercu = 0;
let minuterie = null;

// ---------------------------------------------------------------- Lecture de la saisie

function lireSaisies() {
  const saisies = {};
  for (const [identifiant, { eleves }] of controles) saisies[identifiant] = { eleves: lireValeur(eleves) };
  return saisies;
}

/** Les chiffres de l'école : élèves (obligatoire), montant alloué (vide ou égal au calcul = calculé) et taux par élève. Lève une `Error` lisible. */
function lireEcole() {
  const elevesEcole = lireEffectif(lireValeur(champEleves));
  if (elevesEcole === null) throw new Error('Saisissez le nombre d’élèves de l’école.');
  let montantAlloueForce;
  try {
    montantAlloueForce = montantForceSaisi(versCentimes(lireValeur(champMontant)), montantCalculeAffiche);
  } catch {
    throw new Error('Le montant alloué est illisible : saisissez un montant en euros, ou videz le champ pour le calcul.');
  }
  const taux = lireTaux((identifiant) => lireValeur(champsTaux.get(identifiant)));
  return { elevesEcole, montantAlloueForce, ...taux };
}

// ---------------------------------------------------------------- Aperçu (calculé par le serveur, jamais ici)

function viderApercu(message) {
  par('apercu-annee').replaceChildren(creer('p', { class: 'aide' }, message));
  for (const cellule of apercus.values()) cellule.textContent = '—';
  totalEleves.textContent = '—';
  totalTranche1.textContent = '—';
}

function dessinerApercu(vue) {
  const liste = creer('dl', { class: 'detail-annee' });
  // Le même récapitulatif que l'administration, sur l'aperçu calculé par le serveur.
  for (const [terme, valeur] of lignesRecapitulatif(vue)) liste.append(creer('dt', {}, terme), creer('dd', {}, valeur));
  const contenu = [liste];
  const ecart = ecartEffectifs(vue.elevesTranche1Total, vue.elevesEcole);
  if (ecart) contenu.push(creer('mg-message', { variant: 'warning' }, `Tranche 1 : ${ecart}.`));
  par('apercu-annee').replaceChildren(...contenu);
  for (const { professeurId, part1 } of vue.lignes) apercus.get(professeurId).textContent = euros(part1);
  // Totaux de l'aperçu : l'effectif compté par le serveur, et la somme des parts qu'il a calculées.
  totalEleves.textContent = String(vue.elevesTranche1Total);
  totalTranche1.textContent = euros(vue.lignes.reduce((somme, { part1 }) => somme + part1, 0));
  afficherMontantCalcule(vue);
}

/**
 * Tant que le montant alloué n'est pas forcé, son champ montre le calcul du serveur (élèves × montant
 * par élève). Le champ n'est réécrit que si sa valeur change : le `value-change` qui en découle
 * redemande un aperçu identique, qui ne réécrit plus rien.
 */
function afficherMontantCalcule(vue) {
  if (vue.montantAlloueForce !== null) return;
  montantCalculeAffiche = vue.montantCalcule;
  let actuel;
  try {
    actuel = versCentimes(lireValeur(champMontant));
  } catch {
    actuel = undefined;
  }
  if (actuel !== vue.montantCalcule) champMontant.value = saisieEnEuros(vue.montantCalcule);
}

async function actualiserApercu() {
  const numero = ++demandeApercu;
  let corps;
  try {
    const ecole = lireEcole();
    const choix = construireChoix(preparation.lignes, lireSaisies());
    corps = { annee: preparation.anneeCible, ...ecole, effectifs: choix.map(({ professeurId, elevesTranche1 }) => ({ professeurId, elevesTranche1, elevesTranche2: null })) };
  } catch (erreur) {
    viderApercu(erreur.message);
    return;
  }
  try {
    const vue = await appel('POST', '/api/annees/apercu', corps);
    if (numero === demandeApercu && preparation) dessinerApercu(vue);
  } catch (erreur) {
    if (numero === demandeApercu) viderApercu(erreur.message);
  }
}

/** Les champs changent à chaque frappe : on attend une courte pause avant de demander l'aperçu. */
function programmerApercu() {
  clearTimeout(minuterie);
  minuterie = setTimeout(() => actualiserApercu(), 300);
}

// ---------------------------------------------------------------- Dessin

function construireTable(lignes, anneeCible) {
  const conteneur = creer('mg-table', { 'full-width': '', class: 'tableau-rose' });
  const table = creer('table');
  table.append(creer('caption', {}, `Effectifs de janvier ${anneeCible}`));
  const entete = creer('tr');
  for (const titre of ['Professeur', 'Élèves en tranche 1', 'Tranche 1 (aperçu)']) entete.append(creer('th', { scope: 'col' }, titre));
  const enTete = creer('thead');
  enTete.append(entete);
  const corps = creer('tbody');
  corps.append(...lignes);
  totalEleves = creer('span', {}, '—');
  totalTranche1 = creer('span', {}, '—');
  const total = creer('tr');
  const [celluleEleves, celluleTranche1] = [creer('td'), creer('td')];
  celluleEleves.append(totalEleves);
  celluleTranche1.append(totalTranche1);
  total.append(creer('th', { scope: 'row' }, 'Total'), celluleEleves, celluleTranche1);
  const pied = creer('tfoot');
  pied.append(total);
  table.append(enTete, corps, pied);
  conteneur.append(table);
  return conteneur;
}

function ligneProfesseur(ligne) {
  const nom = nomComplet(ligne);
  const eleves = creer('mg-input-numeric', {
    identifier: `eleves-${ligne.professeurId}`,
    label: `Élèves de ${nom} en tranche 1`,
    'label-hide': '',
    type: 'integer',
    min: '0',
  });
  eleves.value = ligne.elevesTranche1Propose;
  controles.set(ligne.professeurId, { eleves });
  const apercu = creer('span', {}, '—');
  apercus.set(ligne.professeurId, apercu);

  // Ces événements ne font que redemander l'aperçu : le signal nul de l'initialisation est sans effet.
  eleves.addEventListener('value-change', programmerApercu);

  const cellules = [creer('td', {}, nom), creer('td'), creer('td')];
  cellules[1].append(eleves);
  cellules[2].append(apercu);
  const tr = creer('tr');
  tr.append(...cellules);
  return tr;
}

function dessiner() {
  montantCalculeAffiche = null;
  controles = new Map();
  apercus = new Map();
  const { anneeSource, anneeCible, lignes, elevesEcolePropose } = preparation;

  const ecole = creer('div', { class: 'ajout formulaire-en-ligne' });
  champEleves = creer('mg-input-numeric', { identifier: 'eleves-ecole', label: `Élèves de l’école en ${anneeCible}`, type: 'integer', min: '0', required: '' });
  champEleves.value = elevesEcolePropose;
  champMontant = creer('mg-input-numeric', {
    identifier: 'montant-alloue',
    label: 'Montant alloué (en euros)',
    type: 'decimal',
    'decimal-length': '2',
    min: '0',
    'help-text': 'Calculé dès la saisie des élèves : élèves × montant alloué par élève. Tapez un autre montant pour l’imposer ; videz le champ pour revenir au calcul.',
  });
  champEleves.addEventListener('value-change', programmerApercu);
  champMontant.addEventListener('value-change', programmerApercu);
  ecole.append(champEleves, champMontant);
  // Les taux de la nouvelle année : ceux de l'année en cours, modifiables.
  champsTaux = new Map();
  for (const { cle, identifiant, label } of CHAMPS_TAUX) {
    const champ = creer('mg-input-numeric', { identifier: identifiant, label, type: 'decimal', 'decimal-length': '2', min: '0', required: '' });
    champ.value = saisieEnEuros(preparation.tauxProposes[cle]);
    champ.addEventListener('value-change', programmerApercu);
    champsTaux.set(identifiant, champ);
    ecole.append(champ);
  }

  const lignesTable = lignes.map(ligneProfesseur);
  const explication = creer(
    'p',
    { class: 'aide' },
    'Chaque année est indépendante : ce qui n’a pas été dépensé en ' + anneeSource + ' ne passe pas en ' + anneeCible + '. La tranche 2 se saisira en septembre.',
  );
  const bouton = creer('mg-button', { variant: 'primary', id: 'demander-cloture' }, `Créer l’année ${anneeCible}…`);
  bouton.addEventListener('click', demanderConfirmation);
  const actions = creer('div', { class: 'ajout' });
  actions.append(bouton);
  par('zone-cloture').replaceChildren(
    creer('h2', { class: 'section' }, `L’école en ${anneeCible}`),
    ecole,
    creer('div', { id: 'apercu-annee', 'aria-live': 'polite' }),
    creer('h2', { class: 'section' }, 'Les professeurs'),
    lignes.length === 0 ? creer('p', {}, 'Aucun professeur actif : l’année sera créée sans dotation.') : construireTable(lignesTable, anneeCible),
    explication,
    actions,
  );
  actualiserApercu();
}

// ---------------------------------------------------------------- Créer l'année

function demanderConfirmation() {
  if (!preparation) return;
  zoneMessagesModal.replaceChildren();
  effacerMessages();
  try {
    lireEcole();
    construireChoix(preparation.lignes, lireSaisies());
  } catch (erreur) {
    afficherErreur(erreur.message);
    return;
  }
  const { anneeCible, lignes } = preparation;
  par('cloture-texte').textContent = `Vous allez créer l’année ${anneeCible} et les dotations de ${pluriel(lignes.length, 'professeur')}. L’année ${anneeCible} deviendra l’année courante.`;
  ouvrir(modal);
}

par('annuler-cloture').addEventListener('click', () => fermer(modal));

/** Explique un refus du serveur sans jargon : année déjà créée, ou professeurs nommés plutôt qu'identifiés. */
function expliquer(erreur) {
  if (erreur.statut === 409) {
    return `L’année ${preparation.anneeCible} existe déjà. Rien n’a été modifié ; consultez l’administration.`;
  }
  const identifiants = erreur.details?.professeurIds;
  if (erreur.statut === 400 && Array.isArray(identifiants) && identifiants.length > 0) {
    return `${erreur.message} Professeurs concernés : ${nommerProfesseurs(identifiants, preparation.lignes).join(', ')}.`;
  }
  return erreur.message;
}

async function cloturer() {
  if (!preparation || envoiEnCours) return;
  let choix;
  let ecole;
  try {
    ecole = lireEcole();
    choix = construireChoix(preparation.lignes, lireSaisies());
  } catch (erreur) {
    zoneMessagesModal.replaceChildren(creer('mg-message', { variant: 'danger' }, erreur.message));
    return;
  }
  const { anneeSource, anneeCible } = preparation;
  envoiEnCours = true;
  let reponse;
  try {
    reponse = await appel('POST', '/api/annees/cloture', { anneeSource, anneeCible, ...ecole, choix });
  } catch (erreur) {
    zoneMessagesModal.replaceChildren(creer('mg-message', { variant: 'danger' }, expliquer(erreur)));
    return;
  } finally {
    envoiEnCours = false;
  }
  preparation = null;
  fermer(modal);
  par('introduction').textContent = '';
  par('zone-cloture').replaceChildren();
  const succes = creer('mg-message', { variant: 'success' });
  succes.append(
    `Année ${reponse.anneeCourante} créée : ${pluriel(reponse.dotationsCreees, 'dotation')} enregistrée${reponse.dotationsCreees > 1 ? 's' : ''}. `,
    creer('a', { href: 'administration.html' }, `Voir l’année ${reponse.anneeCourante} dans l’administration`),
  );
  effacerMessages();
  par('messages').append(succes);
}

par('confirmer-cloture').addEventListener('click', cloturer);

// ---------------------------------------------------------------- Démarrage

try {
  const { anneeCourante } = await appel('GET', '/api/annees');
  if (!anneeCourante) {
    afficherMessage('Aucune année courante n’est définie : il n’y a pas d’année à clôturer.', 'warning');
  } else {
    preparation = await appel('GET', `/api/annees/cloture?annee=${encodeURIComponent(anneeCourante)}`);
    par('introduction').textContent = `Vous créez l’année ${preparation.anneeCible}, à partir de ${preparation.anneeSource} : indiquez le nombre d’élèves de l’école, puis, pour chaque professeur actif, ses élèves de janvier.`;
    dessiner();
  }
} catch (erreur) {
  effacerMessages();
  afficherErreur(erreur.message);
}
