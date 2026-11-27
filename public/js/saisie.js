import { appel, envoyerFormulaire } from './api.js';
import { afficherErreur, afficherMessage, afficherNavigation, creer, effacerMessages, enEuros, exigerRole } from './commun.js';
import { dateDuJour, decrireDotation, depasseLeRestant, sansDotation, versCentimes } from './calculs.js';

const moi = await exigerRole('administrateur');
afficherNavigation('saisie', moi);

const par = (id) => document.getElementById(id);
const formulaire = par('formulaire-depense');
const champ = (identifiant) => formulaire.querySelector(`[identifier="${identifiant}"]`);
const [date, libelle, montant, justificatif] = ['date', 'libelle', 'montant', 'justificatif'].map(champ);
const encart = par('encart-solde');
const zoneDepassement = par('avertissement-depassement');

let selecteurAnnee = null;
let selecteurProfesseur = null;
/** Ligne de synthèse du professeur choisi sur l'année choisie ; `undefined` : aucune. */
let ligne;
/** Le rechargement le plus récent gagne : une réponse tardive ne doit pas écraser l'encart. */
let numeroChargement = 0;

function dessinerDepassement() {
  const depasse = selecteurProfesseur?.value && ligne !== undefined && depasseLeRestant(montant.value, ligne.restant);
  if (!depasse) {
    zoneDepassement.replaceChildren();
    return;
  }
  zoneDepassement.replaceChildren(creer(
    'mg-message',
    { variant: 'warning' },
    `Ce montant dépasse le restant de ${enEuros(ligne.restant)} €. Vous pouvez enregistrer la dépense : le solde deviendra négatif.`,
  ));
}

function dessinerEncart() {
  if (!selecteurProfesseur?.value) {
    encart.replaceChildren();
    return;
  }
  const carte = creer('mg-card', { class: 'solde' });
  if (sansDotation(ligne)) {
    carte.append(creer('p', {}, `Aucune dotation pour ce professeur sur l’année ${selecteurAnnee.value}. Vous pouvez saisir la facture quand même ; pensez à enregistrer la dotation dans l’administration.`));
    const lien = creer('mg-button', { variant: 'flat' }, 'Aller à l’administration');
    lien.addEventListener('click', () => location.assign('administration.html'));
    carte.append(lien);
    if (ligne?.depense) carte.append(creer('p', {}, `Déjà dépensé : ${enEuros(ligne.depense)} €`));
  } else {
    carte.append(
      creer('p', {}, `Dotation : ${decrireDotation(ligne)}`),
      creer('p', {}, `Déjà dépensé : ${enEuros(ligne.depense)} €`),
      creer('p', { class: 'solde__restant' }, `Restant : ${enEuros(ligne.restant)} €`),
    );
  }
  encart.replaceChildren(carte);
}

/** Relit la synthèse de l'année et en tire la ligne du professeur choisi. */
async function chargerSolde() {
  const rang = ++numeroChargement;
  if (!selecteurProfesseur?.value) {
    ligne = undefined;
    dessinerEncart();
    dessinerDepassement();
    return;
  }
  const professeurId = selecteurProfesseur.value;
  const synthese = await appel('GET', `/api/synthese?annee=${encodeURIComponent(selecteurAnnee.value)}`);
  if (rang !== numeroChargement) return;
  ligne = synthese.lignes.find((candidate) => candidate.professeurId === professeurId);
  dessinerEncart();
  dessinerDepassement();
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
  donnees.append('anneeScolaire', selecteurAnnee.value);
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
  selecteurAnnee.value = anneeCourante ?? annees.at(-1);
  selecteurProfesseur = creer('mg-input-select', { identifier: 'professeur', label: 'Professeur', required: '', 'label-on-top': '', placeholder: 'Choisir un professeur' });
  selecteurProfesseur.items = professeurs.map((p) => ({ title: `${p.nom} ${p.prenom}`, value: p._id }));
  for (const selecteur of [selecteurAnnee, selecteurProfesseur]) selecteur.addEventListener('value-change', recharger);
  par('zone-annee').append(selecteurAnnee);
  par('zone-professeur').append(selecteurProfesseur);
  date.value = dateDuJour(new Date());
  if (professeurs.length === 0) afficherMessage('Aucun professeur actif : ajoutez-en un dans l’administration avant de saisir une dépense.', 'warning');
} catch (erreur) {
  effacerMessages();
  afficherErreur(erreur.message);
}
