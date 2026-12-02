import { appel, envoyerFormulaire } from './api.js';
import { afficherErreur, afficherMessage, afficherNavigation, creer, effacerMessages, enEuros, exigerRole } from './commun.js';
import { dateDuJour, decrireDotation, depasseLeRestant, sansDotation, versCentimes } from './calculs.js';
import { TITRES_PROFESSEURS, construireTable, lignesProfesseur, nomComplet } from './tableau-professeurs.js';

const moi = await exigerRole('administrateur');
afficherNavigation('saisie', moi);

const par = (id) => document.getElementById(id);
const formulaire = par('formulaire-depense');
const champ = (identifiant) => formulaire.querySelector(`[identifier="${identifiant}"]`);
const [date, libelle, montant, justificatif] = ['date', 'libelle', 'montant', 'justificatif'].map(champ);
const encart = par('encart-solde');
const zoneDepassement = par('avertissement-depassement');
const zoneDepenses = par('depenses-professeur');

let selecteurAnnee = null;
let selecteurProfesseur = null;
/** Ligne de synthèse du professeur choisi sur l'année choisie ; `undefined` : aucune. */
let ligne;
/** Faux tant que la synthèse du professeur et de l'année choisis n'est pas arrivée : aucun solde périmé n'est montré. */
let soldeCharge = false;
let initialise = false;
/** Professeurs dont on a masqué les dépenses : elles restent masquées après une saisie. */
const masques = new Set();
/** Le rechargement le plus récent gagne : une réponse tardive ne doit pas écraser l'encart. */
let numeroChargement = 0;

function dessinerDepassement() {
  const depasse = selecteurProfesseur?.value && soldeCharge && depasseLeRestant(montant.value, ligne?.restant ?? 0);
  if (!depasse) {
    zoneDepassement.replaceChildren();
    return;
  }
  zoneDepassement.replaceChildren(creer(
    'mg-message',
    { variant: 'warning' },
    `Ce montant dépasse le restant de ${enEuros(ligne?.restant ?? 0)} €. Vous pouvez enregistrer la dépense : le solde deviendra négatif.`,
  ));
}

function dessinerEncart() {
  if (!selecteurProfesseur?.value || !soldeCharge) {
    encart.replaceChildren();
    return;
  }
  const carte = creer('mg-card', { class: 'solde' });
  if (sansDotation(ligne)) {
    carte.append(
      creer('p', {}, `Dotation de 0 € ou non enregistrée pour ce professeur sur l’année ${selecteurAnnee.value}. Vous pouvez saisir la facture quand même ; pensez à enregistrer la dotation dans l’administration.`),
      creer('p', {}, `Déjà dépensé : ${enEuros(ligne?.depense ?? 0)} €`),
      creer('p', { class: 'solde__restant' }, `Restant : ${enEuros(ligne?.restant ?? 0)} €`),
      creer('a', { href: 'administration.html' }, 'Aller à l’administration'),
    );
  } else {
    carte.append(
      creer('p', {}, `Dotation : ${decrireDotation(ligne)}`),
      creer('p', {}, `Déjà dépensé : ${enEuros(ligne.depense)} €`),
      creer('p', { class: 'solde__restant' }, `Restant : ${enEuros(ligne.restant)} €`),
    );
  }
  encart.replaceChildren(carte);
}

/** Le tableau de la vue d'ensemble, réduit au professeur choisi, sans Modifier / Supprimer. */
function dessinerDepenses() {
  if (!selecteurProfesseur?.value || !soldeCharge) {
    zoneDepenses.replaceChildren();
    return;
  }
  const annee = selecteurAnnee.value;
  if (!ligne) {
    zoneDepenses.replaceChildren(creer('p', {}, `Aucune dotation ni dépense pour ce professeur sur l’année ${annee}.`));
    return;
  }
  zoneDepenses.replaceChildren(
    creer('h2', {}, `Dépenses de ${nomComplet(ligne)} sur l’année ${annee}`),
    construireTable(
      `Dotation, dépenses et restant de ${nomComplet(ligne)} sur l’année ${annee}`,
      TITRES_PROFESSEURS,
      lignesProfesseur(ligne, {
        estDeplie: (id) => !masques.has(id),
        surBascule: (id, ouvert) => (ouvert ? masques.delete(id) : masques.add(id)),
      }),
    ),
  );
}

/** Relit la synthèse de l'année et en tire la ligne du professeur choisi. */
async function chargerSolde() {
  const rang = ++numeroChargement;
  ligne = undefined;
  soldeCharge = false;
  dessinerEncart();
  dessinerDepassement();
  dessinerDepenses();
  if (!selecteurProfesseur?.value) return;
  const professeurId = selecteurProfesseur.value;
  const synthese = await appel('GET', `/api/synthese?annee=${encodeURIComponent(selecteurAnnee.value)}`);
  if (rang !== numeroChargement) return;
  ligne = synthese.lignes.find((candidate) => candidate.professeurId === professeurId);
  soldeCharge = true;
  dessinerEncart();
  dessinerDepassement();
  dessinerDepenses();
}

const recharger = () => chargerSolde().catch((erreur) => afficherErreur(erreur.message));

function viderLaSaisie() {
  libelle.reset();
  montant.reset();
  justificatif.reset();
  date.value = dateDuJour(new Date());
  zoneDepassement.replaceChildren();
}

montant.addEventListener('value-change', dessinerDepassement);

formulaire.addEventListener('form-submit', async () => {
  if (!initialise) {
    afficherErreur('La page n’a pas pu se charger : rechargez-la avant de Professeur - Saisir une dépense.');
    return;
  }
  if (!formulaire.valid) return;
  let centimes;
  try {
    centimes = versCentimes(montant.value);
    if (!centimes) throw new Error('Le montant doit être strictement positif.');
  } catch (erreur) {
    afficherErreur(erreur.message);
    return;
  }
  const donnees = new FormData();
  donnees.append('professeurId', selecteurProfesseur.value);
  donnees.append('annee', selecteurAnnee.value);
  donnees.append('date', date.value);
  donnees.append('libelle', libelle.value.trim());
  donnees.append('montant', String(centimes));
  const fichier = justificatif.value?.[0] ?? justificatif.value;
  if (fichier instanceof File) donnees.append('justificatif', fichier);

  const libelleEnregistre = libelle.value.trim();
  try {
    await envoyerFormulaire('POST', '/api/depenses', donnees);
  } catch (erreur) {
    afficherErreur(erreur.message);
    return;
  }
  viderLaSaisie();
  try {
    await chargerSolde();
  } catch (erreur) {
    afficherMessage(`La dépense « ${libelleEnregistre} » (${enEuros(centimes)} €) est enregistrée, mais le solde n’a pas pu être relu : ${erreur.message}`, 'warning');
    return;
  }
  afficherMessage(`Dépense enregistrée : « ${libelleEnregistre} », ${enEuros(centimes)} €. Nouveau restant : ${enEuros(ligne?.restant ?? 0)} €.`, 'success');
});

// ---------------------------------------------------------------- Démarrage

try {
  const [{ annees, anneeCourante }, professeurs] = await Promise.all([
    appel('GET', '/api/annees'),
    appel('GET', '/api/professeurs?actifs=true'),
  ]);
  // mg-input-select exige ses éléments dès l'insertion : on ne les crée qu'une fois les données connues.
  selecteurAnnee = creer('mg-input-select', { identifier: 'annee', label: 'Année d’imputation', required: '', 'label-on-top': '' });
  selecteurAnnee.items = annees.map((annee) => ({ title: annee, value: annee }));
  const anneeInitiale = anneeCourante ?? annees.at(-1);
  if (anneeInitiale) selecteurAnnee.value = anneeInitiale;
  selecteurProfesseur = creer('mg-input-select', { identifier: 'professeur', label: 'Professeur', required: '', 'label-on-top': '', placeholder: 'Choisir un professeur' });
  selecteurProfesseur.items = professeurs.map((p) => ({ title: `${p.nom} ${p.prenom}`, value: p._id }));
  for (const selecteur of [selecteurAnnee, selecteurProfesseur]) selecteur.addEventListener('value-change', recharger);
  par('zone-annee').append(selecteurAnnee);
  par('zone-professeur').append(selecteurProfesseur);
  date.value = dateDuJour(new Date());
  initialise = true;
  if (professeurs.length === 0) afficherMessage('Aucun professeur actif : ajoutez-en un dans l’administration avant de Professeur - Saisir une dépense.', 'warning');
} catch (erreur) {
  effacerMessages();
  afficherErreur(erreur.message);
}
