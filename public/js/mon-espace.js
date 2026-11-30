import { appel } from './api.js';
import { afficherErreur, afficherNavigation, creer, enEuros, exigerRole } from './commun.js';
import { anneesProposees, decrireDotation, libelleTranche2, lienDocument, restantEnAlerte, salutation, sansDotation } from './calculs.js';

const moi = await exigerRole('professeur');
afficherNavigation('mon-espace', moi);

const par = (id) => document.getElementById(id);
const zoneContenu = par('contenu-espace');
const euros = (centimes) => `${enEuros(centimes)} €`;

let selecteurAnnee = null;
/** Réponse de `GET /api/mon-espace` pour l'année affichée ; `null` tant qu'elle n'est pas arrivée. */
let espace = null;
/** Le rechargement le plus récent gagne : une réponse tardive ne doit pas écraser des données plus fraîches. */
let numeroChargement = 0;

// ---------------------------------------------------------------- Dessin

function encartSolde() {
  const carte = creer('mg-card', { class: 'solde' });
  const restant = creer('p', { class: 'solde__restant' }, 'Restant : ');
  restant.append(restantEnAlerte(espace.restant) ? creer('span', { class: 'solde__alerte' }, euros(espace.restant)) : document.createTextNode(euros(espace.restant)));
  carte.append(
    creer('p', {}, `Tranche 1 (janvier) : ${espace.tranche1Etat === 'a-saisir' ? 'À saisir' : euros(espace.tranche1)}`),
    creer('p', {}, `Tranche 2 (septembre) : ${libelleTranche2(espace.tranche2Etat, espace.tranche2)}`),
    creer('p', {}, sansDotation(espace) ? 'Aucune dotation enregistrée pour cette année.' : `Dotation de l’année : ${decrireDotation(espace)}`),
    creer('p', {}, `Déjà dépensé : ${euros(espace.depense)}`),
    restant,
  );
  return carte;
}

function ligneDepense(depense) {
  const justificatif = creer('td');
  if (depense.document) {
    justificatif.append(creer('a', { href: lienDocument(depense._id) }, `Télécharger ${depense.document.nomOrigine}`));
  } else {
    justificatif.append(document.createTextNode('aucun justificatif'));
  }
  const tr = creer('tr');
  tr.append(creer('td', {}, depense.date), creer('td', {}, depense.libelle), creer('td', {}, euros(depense.montant)), justificatif);
  return tr;
}

/** Un `mg-table` portant sa table native : il lui faut sa table dès l'insertion. */
function tableDepenses() {
  const conteneur = creer('mg-table', { 'full-width': '' });
  const table = creer('table');
  table.append(creer('caption', {}, `Mes dépenses de l’année ${espace.annee}`));
  const entete = creer('tr');
  for (const titre of ['Date', 'Libellé', 'Montant', 'Justificatif']) entete.append(creer('th', { scope: 'col' }, titre));
  const enTete = creer('thead');
  enTete.append(entete);
  const corps = creer('tbody');
  corps.append(...espace.depenses.map(ligneDepense));
  table.append(enTete, corps);
  conteneur.append(table);
  return conteneur;
}

function dessiner() {
  if (!espace) {
    zoneContenu.replaceChildren();
    return;
  }
  const section = creer('section', { class: 'section' });
  section.append(creer('h2', {}, 'Mes dépenses'));
  section.append(espace.depenses.length === 0 ? creer('p', {}, 'Aucune dépense enregistrée pour cette année.') : tableDepenses());
  zoneContenu.replaceChildren(encartSolde(), section);
}

/** Aucune dotation ni dépense, sur aucune année : on l'explique au lieu d'afficher un sélecteur vide et des zéros. */
function dessinerSansAnnee() {
  zoneContenu.replaceChildren(creer(
    'mg-message',
    { variant: 'info' },
    'Aucune dotation ni dépense n’est encore enregistrée à votre nom. Votre solde et vos dépenses apparaîtront ici dès que le gestionnaire les aura saisies.',
  ));
}

// ---------------------------------------------------------------- Chargement

/** Relit l'espace de l'année demandée (l'année courante si aucune). Tout ce qui s'affiche vient de la réponse. */
async function charger(annee) {
  const rang = ++numeroChargement;
  espace = null;
  dessiner();
  const reponse = await appel('GET', annee ? `/api/mon-espace?annee=${encodeURIComponent(annee)}` : '/api/mon-espace');
  if (rang !== numeroChargement) return;
  espace = reponse;
  par('salutation').textContent = salutation(espace.professeur);
  if (espace.annees.length === 0) {
    dessinerSansAnnee();
    return;
  }
  if (!selecteurAnnee) creerSelecteur();
  dessiner();
}

/** mg-input-select exige ses éléments dès l'insertion : on ne le crée qu'une fois les années connues. */
function creerSelecteur() {
  selecteurAnnee = creer('mg-input-select', { identifier: 'annee', label: 'Année', 'label-on-top': '' });
  selecteurAnnee.items = anneesProposees(espace.annees, espace.annee).map((annee) => ({ title: annee, value: annee }));
  selecteurAnnee.value = espace.annee;
  selecteurAnnee.addEventListener('value-change', (evenement) => {
    // À l'initialisation, mg-input-select émet un événement sans valeur : on l'ignore.
    const annee = evenement.detail;
    if (!annee || annee === espace?.annee) return;
    charger(annee).catch((erreur) => afficherErreur(erreur.message));
  });
  par('zone-annee').append(selecteurAnnee);
}

try {
  await charger(null);
} catch (erreur) {
  afficherErreur(erreur.message);
}
