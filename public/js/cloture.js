import { appel } from './api.js';
import { afficherErreur, afficherMessage, afficherNavigation, creer, effacerMessages, enEuros, exigerRole } from './commun.js';
import { saisieEnEuros, construireChoix, dotationTotale, nommerProfesseurs, versCentimes } from './calculs.js';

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

/** Préparation reçue de `GET /api/annees/cloture` ; `null` tant que l'écran n'est pas prêt, ou une fois la clôture faite. */
let preparation = null;
/** Les contrôles de chaque ligne, par identifiant de professeur : la saisie est lue sur eux, jamais recopiée. */
let controles = new Map();
/** Vrai de l'envoi jusqu'à sa réponse : un second clic sur « Clôturer » ne lance pas une seconde clôture. */
let envoiEnCours = false;

// ---------------------------------------------------------------- Lecture de la saisie

const lireMontant = (champ) => (champ.value === null || champ.value === undefined ? '' : String(champ.value));
// mg-input-checkbox porte une liste d'options ; la nôtre n'en a qu'une.
const lireCase = (champ) => champ.value?.[0]?.value === true;

function lireSaisies() {
  const saisies = {};
  for (const [identifiant, { montant, report }] of controles) saisies[identifiant] = { montant: lireMontant(montant), reportActif: lireCase(report) };
  return saisies;
}

// ---------------------------------------------------------------- Dessin

/** La phrase sous le tableau pour un professeur, recalculée à chaque changement de montant ou de case. */
function phraseTotal(ligne) {
  const { montant, report } = controles.get(ligne.professeurId);
  let saisi;
  try {
    saisi = versCentimes(lireMontant(montant));
  } catch {
    saisi = null;
  }
  const nom = nomComplet(ligne);
  if (saisi === null) return `Nouvelle dotation totale de ${nom} : saisissez un montant valide.`;
  const reporte = lireCase(report);
  let phrase = `Nouvelle dotation totale de ${nom} : ${euros(dotationTotale(saisi, ligne.restant, reporte))}`;
  if (reporte && ligne.restant < 0) phrase += ` (restant négatif reporté : la dotation est amputée de ${euros(-ligne.restant)})`;
  return phrase;
}

function construireTable(lignes, anneeSource) {
  const conteneur = creer('mg-table', { 'full-width': '' });
  const table = creer('table');
  table.append(creer('caption', {}, `Restants de l’année ${anneeSource} et dotations de l’année suivante`));
  const entete = creer('tr');
  for (const titre of ['Professeur', `Restant ${anneeSource}`, 'Nouvelle dotation (en euros)', 'Report']) entete.append(creer('th', { scope: 'col' }, titre));
  const enTete = creer('thead');
  enTete.append(entete);
  const corps = creer('tbody');
  corps.append(...lignes);
  table.append(enTete, corps);
  conteneur.append(table);
  return conteneur;
}

function ligneProfesseur(ligne, phrases) {
  const nom = nomComplet(ligne);
  const montant = creer('mg-input-numeric', {
    identifier: `montant-${ligne.professeurId}`,
    label: `Nouvelle dotation de ${nom} (en euros)`,
    'label-hide': '',
    type: 'decimal',
    'decimal-length': '2',
    min: '0',
    required: '',
  });
  montant.value = saisieEnEuros(ligne.montantPropose);
  const report = creer('mg-input-checkbox', {
    identifier: `report-${ligne.professeurId}`,
    label: `Report du restant de ${nom}`,
    'label-hide': '',
  });
  report.value = [{ title: `Reporter le restant de ${nom}`, value: false }];
  controles.set(ligne.professeurId, { montant, report });

  // Ces événements ne font que mettre à jour une phrase : le signal nul de l'initialisation est sans effet.
  const actualiser = () => {
    phrases.get(ligne.professeurId).textContent = phraseTotal(ligne);
  };
  montant.addEventListener('value-change', actualiser);
  report.addEventListener('value-change', actualiser);

  const cellules = [creer('td', {}, nom), creer('td'), creer('td'), creer('td')];
  // La table vit dans le shadow DOM de mg-table, qui réécrit le `part` des cellules : seul un `part` posé sur un enfant survit.
  cellules[1].append(ligne.restant < 0 ? creer('span', { part: 'restant-negatif' }, euros(ligne.restant)) : document.createTextNode(euros(ligne.restant)));
  cellules[2].append(montant);
  cellules[3].append(report);
  const tr = creer('tr');
  tr.append(...cellules);
  return tr;
}

function dessiner() {
  controles = new Map();
  const { anneeSource, anneeCible, lignes } = preparation;
  if (lignes.length === 0) {
    par('zone-cloture').replaceChildren(creer('p', {}, 'Aucun professeur actif : il n’y a aucune dotation à créer.'));
    return;
  }
  const phrases = new Map(lignes.map((ligne) => [ligne.professeurId, creer('li')]));
  const lignesTable = lignes.map((ligne) => ligneProfesseur(ligne, phrases));
  for (const ligne of lignes) phrases.get(ligne.professeurId).textContent = phraseTotal(ligne);

  const totaux = creer('ul', { class: 'totaux', 'aria-live': 'polite' });
  totaux.append(...phrases.values());
  const explication = creer(
    'p',
    { class: 'aide' },
    'Cocher « Reporter » enregistre un choix, pas un montant : le report est recalculé à partir du restant réel de l’année précédente. Si vous corrigez ensuite une dépense de l’année passée, les dotations suivantes se réajustent d’elles-mêmes.',
  );
  const bouton = creer('mg-button', { variant: 'primary', id: 'demander-cloture' }, `Clôturer l’année ${anneeSource}…`);
  bouton.addEventListener('click', demanderConfirmation);
  const actions = creer('div', { class: 'ajout' });
  actions.append(bouton);
  par('zone-cloture').replaceChildren(
    construireTable(lignesTable, anneeSource),
    creer('h2', { class: 'section' }, `Dotations totales de l’année ${anneeCible}`),
    totaux,
    explication,
    actions,
  );
}

// ---------------------------------------------------------------- Clôturer

function demanderConfirmation() {
  if (!preparation) return;
  zoneMessagesModal.replaceChildren();
  effacerMessages();
  try {
    construireChoix(preparation.lignes, lireSaisies());
  } catch (erreur) {
    afficherErreur(erreur.message);
    return;
  }
  const { anneeCible, lignes } = preparation;
  par('cloture-texte').textContent = `Vous allez créer les dotations de l’année ${anneeCible} pour ${pluriel(lignes.length, 'professeur')}. L’année ${anneeCible} deviendra l’année courante.`;
  ouvrir(modal);
}

par('annuler-cloture').addEventListener('click', () => fermer(modal));

/** Explique un refus du serveur sans jargon : année déjà clôturée, ou professeurs nommés plutôt qu'identifiés. */
function expliquer(erreur) {
  if (erreur.statut === 409) {
    return `L’année ${preparation.anneeCible} a déjà des dotations : la clôture a donc déjà été faite. Rien n’a été modifié ; consultez la vue d’ensemble.`;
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
  try {
    choix = construireChoix(preparation.lignes, lireSaisies());
  } catch (erreur) {
    zoneMessagesModal.replaceChildren(creer('mg-message', { variant: 'danger' }, erreur.message));
    return;
  }
  const { anneeSource, anneeCible } = preparation;
  envoiEnCours = true;
  let reponse;
  try {
    reponse = await appel('POST', '/api/annees/cloture', { anneeSource, anneeCible, choix });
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
    `Année ${reponse.anneeScolaireCourante} créée : ${pluriel(reponse.dotationsCreees, 'dotation')} enregistrée${reponse.dotationsCreees > 1 ? 's' : ''}. `,
    creer('a', { href: 'vue-ensemble.html' }, `Voir la vue d’ensemble de l’année ${reponse.anneeScolaireCourante}`),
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
    par('introduction').textContent = `Vous clôturez l’année ${preparation.anneeSource} : pour chaque professeur actif, indiquez la dotation de l’année ${preparation.anneeCible} et choisissez si son restant est reporté. Un restant négatif peut être reporté : l’année suivante démarre alors amputée du dépassement.`;
    dessiner();
  }
} catch (erreur) {
  effacerMessages();
  afficherErreur(erreur.message);
}
