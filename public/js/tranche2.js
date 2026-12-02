import { appel } from './api.js';
import { afficherErreur, afficherMessage, afficherNavigation, creer, effacerMessages, enEuros, exigerRole } from './commun.js';
import { libelleEnveloppe2, libellesMotif, lireEffectif, motifExige } from './calculs.js';

const moi = await exigerRole('administrateur');
afficherNavigation('tranche2', moi);

const par = (id) => document.getElementById(id);
const euros = (centimes) => `${enEuros(centimes)} €`;
const lireValeur = (champ) => (champ.value === null || champ.value === undefined ? '' : String(champ.value));
const formulaire = par('formulaire-tranche2');
const champMotif = formulaire.querySelector('[identifier="motif"]');

/** Vue de l'année (`GET /api/annees/:annee`) ; seuls les professeurs actifs reçoivent une tranche 2. */
let vue = null;
/** Les champs d'effectif et les cellules d'aperçu, par identifiant de professeur. */
let controles = new Map();
/** Les cellules de la ligne Total : septembre et tranche 2 suivent l'aperçu du serveur. */
let totalSeptembre = creer('span', {}, '—');
let totalTranche2 = creer('span', {}, '—');
let envoiEnCours = false;
let demandeApercu = 0;
let minuterie = null;

const lignesActives = () => vue.lignes.filter((ligne) => ligne.actif);

/** Les effectifs saisis ; lève une `Error` qui nomme le professeur si l'un est illisible. */
function lireEffectifs() {
  return lignesActives().map((ligne) => {
    try {
      return { professeurId: ligne.professeurId, elevesTranche2: lireEffectif(lireValeur(controles.get(ligne.professeurId).champ)) };
    } catch (erreur) {
      throw new Error(`${ligne.prenom} ${ligne.nom} : ${erreur.message}`);
    }
  });
}

/**
 * Le motif s'affiche obligatoire (astérisque) dès qu'un effectif de septembre déjà enregistré change,
 * comme l'exige le serveur ; une saisie illisible compte comme un changement.
 */
function actualiserMotif() {
  const exige = lignesActives().some((ligne) => {
    try {
      const saisi = lireEffectif(lireValeur(controles.get(ligne.professeurId).champ));
      return motifExige({ elevesTranche2: ligne.elevesTranche2 }, { elevesTranche2: saisi });
    } catch {
      return true;
    }
  });
  if (exige) champMotif.setAttribute('required', '');
  else champMotif.removeAttribute('required');
  const { label, aide } = libellesMotif(exige, 'Demandé seulement si un effectif de septembre déjà enregistré change.');
  champMotif.setAttribute('label', label);
  champMotif.setAttribute('help-text', aide);
}

// ---------------------------------------------------------------- Aperçu (calculé par le serveur, jamais ici)

/** Aperçu impossible (saisie illisible, refus du serveur) : le message, et des totaux effacés. */
function effacerApercu(message) {
  par('apercu-annee').replaceChildren(creer('p', { class: 'aide' }, message));
  totalSeptembre.textContent = '—';
  totalTranche2.textContent = '—';
}

function dessinerApercu(apercu) {
  const total = apercu.lignes.reduce((somme, ligne) => somme + ligne.part2, 0);
  par('apercu-annee').replaceChildren(creer(
    'p',
    {},
    `Enveloppe de la tranche 2 : ${libelleEnveloppe2(apercu.enveloppe2, apercu.reversements)}, partagée entre ${apercu.elevesTranche2Total} élèves. Total versé : ${euros(total)}.`,
  ));
  for (const { professeurId, part2 } of apercu.lignes) {
    const controle = controles.get(professeurId);
    if (controle) controle.apercu.textContent = euros(part2);
  }
  totalSeptembre.textContent = String(apercu.elevesTranche2Total);
  totalTranche2.textContent = euros(total);
}

async function actualiserApercu() {
  const numero = ++demandeApercu;
  let effectifs;
  try {
    effectifs = lireEffectifs();
  } catch (erreur) {
    effacerApercu(erreur.message);
    return;
  }
  // La tranche 1 reste celle enregistrée : seule la tranche 2 change ici.
  const tranche1 = new Map(vue.lignes.map((ligne) => [ligne.professeurId, ligne.elevesTranche1]));
  try {
    const apercu = await appel('POST', '/api/annees/apercu', {
      annee: vue.annee,
      elevesEcole: vue.elevesEcole,
      montantAlloueForce: vue.montantAlloueForce,
      effectifs: effectifs.map(({ professeurId, elevesTranche2 }) => ({ professeurId, elevesTranche1: tranche1.get(professeurId), elevesTranche2 })),
    });
    if (numero === demandeApercu) dessinerApercu(apercu);
  } catch (erreur) {
    if (numero === demandeApercu) effacerApercu(erreur.message);
  }
}

function programmerApercu() {
  clearTimeout(minuterie);
  minuterie = setTimeout(() => actualiserApercu(), 300);
}

// ---------------------------------------------------------------- Dessin

function ligneProfesseur(ligne) {
  const nom = `${ligne.prenom} ${ligne.nom}`;
  const champ = creer('mg-input-numeric', {
    identifier: `t2-${ligne.professeurId}`,
    label: `Élèves de ${nom} en septembre`,
    'label-hide': '',
    type: 'integer',
    min: '0',
  });
  // Les effectifs changent peu d'une tranche à l'autre : on part de ceux de janvier.
  champ.value = ligne.elevesTranche2 ?? ligne.elevesTranche1;
  champ.addEventListener('value-change', programmerApercu);
  champ.addEventListener('value-change', actualiserMotif);
  const apercu = creer('span', {}, '—');
  controles.set(ligne.professeurId, { champ, apercu });

  const tr = creer('tr');
  const cellule = (contenu) => {
    const td = creer('td');
    td.append(contenu);
    return td;
  };
  tr.append(creer('td', {}, nom), creer('td', {}, ligne.elevesTranche1 === null ? '—' : String(ligne.elevesTranche1)), cellule(champ), cellule(apercu));
  return tr;
}

function dessiner() {
  controles = new Map();
  const conteneur = creer('mg-table', { 'full-width': '', class: 'tableau-rose' });
  const table = creer('table');
  table.append(creer('caption', {}, `Effectifs de septembre ${vue.annee}`));
  const entete = creer('tr');
  for (const titre of ['Professeur', 'Élèves en janvier', 'Élèves en septembre', 'Tranche 2 (aperçu)']) entete.append(creer('th', { scope: 'col' }, titre));
  const enTete = creer('thead');
  enTete.append(entete);
  const corps = creer('tbody');
  corps.append(...lignesActives().map(ligneProfesseur));
  // Ligne Total : janvier est fixe (effectifs enregistrés affichés) ; septembre et tranche 2 suivent l'aperçu.
  const janvier = lignesActives().reduce((somme, ligne) => somme + (ligne.elevesTranche1 ?? 0), 0);
  totalSeptembre = creer('span', {}, '—');
  totalTranche2 = creer('span', {}, '—');
  const [celluleSeptembre, celluleTranche2] = [creer('td'), creer('td')];
  celluleSeptembre.append(totalSeptembre);
  celluleTranche2.append(totalTranche2);
  const ligneTotal = creer('tr');
  ligneTotal.append(creer('th', { scope: 'row' }, 'Total'), creer('td', {}, String(janvier)), celluleSeptembre, celluleTranche2);
  const pied = creer('tfoot');
  pied.append(ligneTotal);
  table.append(enTete, corps, pied);
  conteneur.append(table);
  par('table-tranche2').replaceChildren(conteneur);
  champMotif.value = '';
  actualiserMotif();
  actualiserApercu();
}

// ---------------------------------------------------------------- Validation

formulaire.addEventListener('form-submit', async () => {
  if (!vue || envoiEnCours || !formulaire.valid) return;
  effacerMessages();
  let effectifs;
  try {
    effectifs = lireEffectifs();
  } catch (erreur) {
    afficherErreur(erreur.message);
    return;
  }
  const corps = { effectifs };
  const motif = lireValeur(champMotif).trim();
  if (motif) corps.motif = motif;
  envoiEnCours = true;
  try {
    vue = await appel('PUT', `/api/annees/${encodeURIComponent(vue.annee)}/tranche2`, corps);
    afficherMessage(`Tranche 2 de ${vue.annee} enregistrée : ${euros(vue.enveloppe2Totale)} répartis.`, 'success');
    dessiner();
  } catch (erreur) {
    afficherErreur(erreur.message);
  } finally {
    envoiEnCours = false;
  }
});

// ---------------------------------------------------------------- Démarrage

try {
  const demandee = new URLSearchParams(location.search).get('annee');
  const annee = demandee ?? (await appel('GET', '/api/annees')).anneeCourante;
  if (!annee) {
    afficherMessage('Aucune année courante n’est définie.', 'warning');
  } else {
    vue = await appel('GET', `/api/annees/${encodeURIComponent(annee)}`);
    if (!vue.complete) {
      afficherMessage(`Saisissez d’abord le nombre d’élèves de l’école ${annee} dans l’administration.`, 'warning');
    } else {
      par('introduction').textContent = `Pour chaque professeur actif, vérifiez son nombre d’élèves de septembre ${annee} (prérempli avec celui de janvier), puis validez. Un professeur désactivé ne reçoit pas de tranche 2.`;
      dessiner();
    }
  }
} catch (erreur) {
  afficherErreur(erreur.message);
}
