import { appel } from './api.js';
import { afficherErreur, afficherMessage, afficherNavigation, creer, effacerMessages, enEuros, exigerRole } from './commun.js';
import { ecartEffectifs, libelleEnveloppe2, libellesMotif, lireEffectif, motifExige, phraseDesactivation, saisieEnEuros, versCentimes } from './calculs.js';

const moi = await exigerRole('administrateur');
afficherNavigation('administration', moi);

const par = (id) => document.getElementById(id);
const ouvrir = (modal) => modal.setAttribute('open', '');
const fermer = (modal) => modal.removeAttribute('open');

/** Message dans une zone précise (celle d'une fenêtre modale, que la zone de la page ne laisserait pas voir). */
function messageDans(zone, texte, variante = 'danger') {
  zone.replaceChildren(creer('mg-message', { variant: variante }, texte));
}

// ---------------------------------------------------------------- Professeurs et comptes

const tableProfesseurs = par('table-professeurs');
const formulaireProfesseur = par('formulaire-professeur');
const champProfesseur = (identifiant) => formulaireProfesseur.querySelector(`[identifier="${identifiant}"]`);
const modalSecret = par('modal-secret');
const modalCompte = par('modal-compte');
const modalDesactivation = par('modal-desactivation');
const formulaireCompte = par('formulaire-compte');
const champCompte = formulaireCompte.querySelector('[identifier="identifiant-compte"]');

let professeurs = [];
let professeurDuCompte = null;
let professeurADesactiver = null;

/** Le nom du professeur est dans le nom accessible : sur une colonne de boutons identiques, il les distingue. */
function bouton(libelle, professeur, surClic) {
  const element = creer('mg-button', { variant: 'flat' }, libelle);
  element.append(creer('span', { class: 'mg-u-visually-hidden' }, ` ${professeur.prenom} ${professeur.nom}`));
  element.addEventListener('click', surClic);
  return element;
}

function etatDuCompte(compte) {
  if (!compte) return 'Aucun compte';
  const etat = compte.actif ? 'Compte actif' : 'Compte désactivé';
  return compte.doitChangerMotDePasse ? `${etat}, mot de passe initial à changer` : etat;
}

function ligneProfesseur(professeur) {
  const actions = creer('div', { class: 'actions-ligne' });
  actions.append(professeur.compte
    ? bouton('Réinitialiser le mot de passe', professeur, () => reinitialiser(professeur))
    : bouton('Créer un compte', professeur, () => demanderCreationCompte(professeur)));
  actions.append(professeur.actif
    ? bouton('Désactiver', professeur, () => demanderDesactivation(professeur))
    : bouton('Réactiver', professeur, () => changerEtat(professeur, true)));

  const ligne = creer('tr');
  ligne.append(
    creer('td', {}, professeur.nom),
    creer('td', {}, professeur.prenom),
    creer('td', {}, professeur.actif ? 'Actif' : 'Inactif'),
    creer('td', {}, etatDuCompte(professeur.compte)),
  );
  const celluleActions = creer('td');
  celluleActions.append(actions);
  ligne.append(celluleActions);
  return ligne;
}

/** Un `mg-table` portant sa table native : il lui faut sa table dès l'insertion, d'où sa création ici. */
function construireTable(legende, titres, lignes, messageVide) {
  const conteneur = creer('mg-table', { 'full-width': '' });
  const table = creer('table');
  table.append(creer('caption', {}, legende));
  const entete = creer('tr');
  for (const titre of titres) entete.append(creer('th', { scope: 'col' }, titre));
  const enTete = creer('thead');
  enTete.append(entete);
  table.append(enTete);
  const corps = creer('tbody');
  if (lignes.length === 0) {
    const vide = creer('tr');
    vide.append(creer('td', { colspan: String(titres.length) }, messageVide));
    corps.append(vide);
  }
  corps.append(...lignes);
  table.append(corps);
  conteneur.append(table);
  return conteneur;
}

function dessinerProfesseurs() {
  tableProfesseurs.replaceChildren(construireTable(
    'Professeurs et état de leur compte',
    ['Nom', 'Prénom', 'État', 'Compte', 'Actions'],
    professeurs.map(ligneProfesseur),
    'Aucun professeur pour le moment.',
  ));
}

async function chargerProfesseurs() {
  professeurs = await appel('GET', '/api/professeurs');
  dessinerProfesseurs();
}

formulaireProfesseur.addEventListener('form-submit', async () => {
  if (!formulaireProfesseur.valid) return;
  try {
    await appel('POST', '/api/professeurs', { nom: champProfesseur('nom').value, prenom: champProfesseur('prenom').value });
    formulaireProfesseur.reset();
    effacerMessages();
    await Promise.all([chargerProfesseurs(), chargerDotations()]);
  } catch (erreur) {
    afficherErreur(erreur.message);
  }
});

/** Montre le mot de passe initial, une seule fois : il n'existe plus nulle part ailleurs. */
function montrerSecret(identifiant, motDePasseInitial) {
  par('secret-identifiant').textContent = identifiant;
  par('secret-valeur').textContent = motDePasseInitial;
  par('messages-secret').replaceChildren();
  ouvrir(modalSecret);
}

function demanderCreationCompte(professeur) {
  professeurDuCompte = professeur;
  par('compte-pour').textContent = `Professeur : ${professeur.prenom} ${professeur.nom}`;
  par('messages-compte').replaceChildren();
  champCompte.value = '';
  ouvrir(modalCompte);
}

formulaireCompte.addEventListener('form-submit', async () => {
  const identifiant = champCompte.value?.trim();
  try {
    const compte = await appel('POST', `/api/professeurs/${professeurDuCompte._id}/compte`, identifiant ? { identifiant } : {});
    fermer(modalCompte);
    montrerSecret(compte.identifiant, compte.motDePasseInitial);
    await chargerProfesseurs();
  } catch (erreur) {
    messageDans(par('messages-compte'), erreur.message);
  }
});
par('annuler-compte').addEventListener('click', () => fermer(modalCompte));

async function reinitialiser(professeur) {
  try {
    const { motDePasseInitial } = await appel('POST', `/api/professeurs/${professeur._id}/compte/mot-de-passe`);
    effacerMessages();
    montrerSecret(professeur.compte.identifiant, motDePasseInitial);
    await chargerProfesseurs();
  } catch (erreur) {
    afficherErreur(erreur.message);
  }
}

par('fermer-secret').addEventListener('click', () => {
  par('secret-valeur').textContent = '';
  fermer(modalSecret);
});
// La croix ou Échap ferment aussi la fenêtre : le secret ne doit pas rester dans le DOM.
modalSecret.addEventListener('component-hide', () => {
  par('secret-valeur').textContent = '';
});
par('copier-secret').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(par('secret-valeur').textContent);
    messageDans(par('messages-secret'), 'Mot de passe copié.', 'success');
  } catch {
    messageDans(par('messages-secret'), 'La copie a échoué : sélectionnez le mot de passe et copiez-le à la main.');
  }
});

async function changerEtat(professeur, actif) {
  try {
    await appel('PUT', `/api/professeurs/${professeur._id}`, { nom: professeur.nom, prenom: professeur.prenom, actif });
    effacerMessages();
    await Promise.all([chargerProfesseurs(), chargerDotations()]);
  } catch (erreur) {
    afficherErreur(erreur.message);
  }
}

async function demanderDesactivation(professeur) {
  professeurADesactiver = professeur;
  const consequence = professeur.compte
    ? ' Son compte sera désactivé et il sera déconnecté immédiatement.'
    : '';
  par('desactivation-texte').textContent = `Désactiver ${professeur.prenom} ${professeur.nom} ?${consequence}`;
  par('desactivation-tranche2').textContent = '';
  ouvrir(modalDesactivation);
  // Sa tranche 2 et son reste de l'année courante seront repartagés : on l'annonce avant la confirmation.
  if (!anneeCourante) return;
  try {
    const vue = await appel('GET', `/api/annees/${encodeURIComponent(anneeCourante)}`);
    const sienne = vue.lignes.find((ligne) => ligne.professeurId === professeur._id);
    const autres = vue.lignes.filter((ligne) => ligne.professeurId !== professeur._id && ligne.actif && ligne.elevesTranche2 > 0).length;
    if (professeurADesactiver === professeur) par('desactivation-tranche2').textContent = phraseDesactivation(sienne?.part2 ?? 0, sienne?.resteAReverser ?? 0, autres) ?? '';
  } catch {
    // L'annonce est un confort : la désactivation reste possible sans elle.
  }
}
par('annuler-desactivation').addEventListener('click', () => fermer(modalDesactivation));
par('confirmer-desactivation').addEventListener('click', async () => {
  fermer(modalDesactivation);
  await changerEtat(professeurADesactiver, false);
});

// ---------------------------------------------------------------- Année et dotations

let selecteurAnnee = null;
let anneeCourante = null;
/** Vue de l'année affichée (`GET /api/annees/:annee`) : les montants viennent toujours du serveur. */
let vueAnnee = null;
const formulaireAnnee = par('formulaire-annee');
const champAnnee = (identifiant) => formulaireAnnee.querySelector(`[identifier="${identifiant}"]`);
const formulaireDotations = par('formulaire-dotations');
const champMotifDotations = formulaireDotations.querySelector('[identifier="motif-dotations"]');
const tableDotations = par('table-dotations');
const euros = (centimes) => (centimes === null ? 'À saisir' : `${enEuros(centimes)} €`);
const lireValeur = (champ) => (champ.value === null || champ.value === undefined ? '' : String(champ.value));

// mg-input-checkbox porte une liste d'options ; la nôtre n'en a qu'une.
const lireCase = (champ) => champ.value?.[0]?.value === true;

/**
 * État de la case de report. Pendant l'initialisation de mg-input-checkbox, un `value-change` peut
 * arriver sans valeur : ce signal nul n'est pas un décochage, on garde alors l'état enregistré.
 */
const reportSaisi = (champ, ligne) => (Array.isArray(champ.value) ? lireCase(champ) : ligne.reportActif === true);

/** Le motif s'affiche obligatoire (astérisque) dès qu'une modification l'exige, et cesse de l'être sinon. */
function marquerMotif(champ, exige) {
  if (exige) champ.setAttribute('required', '');
  else champ.removeAttribute('required');
  const { label, aide } = libellesMotif(exige, 'Demandé seulement si une valeur déjà saisie change.');
  champ.setAttribute('label', label);
  champ.setAttribute('help-text', aide);
}

/** Calcul de l'année : élèves de l'école ou montant alloué déjà saisis et modifiés ? Une saisie illisible compte comme un changement. */
function actualiserMotifAnnee() {
  if (!vueAnnee) return;
  let exige;
  try {
    const eleves = lireEffectif(lireValeur(champAnnee('eleves-ecole')));
    const saisie = { montantAlloueForce: versCentimes(lireValeur(champAnnee('montant-alloue'))) };
    if (eleves !== null) saisie.elevesEcole = eleves;
    exige = motifExige({ elevesEcole: vueAnnee.elevesEcole, montantAlloueForce: vueAnnee.montantAlloueForce }, saisie);
  } catch {
    exige = true;
  }
  marquerMotif(champAnnee('motif-annee'), exige);
}

/** Effectifs : une ligne modifie-t-elle une valeur déjà saisie (effectif ou report) ? */
function actualiserMotifDotations() {
  const exige = lignesDotations.some((ligneSaisie) => {
    try {
      const corps = corpsLigne(ligneSaisie);
      return corps !== null && motifExige(ligneSaisie.ligne, corps);
    } catch {
      return true;
    }
  });
  marquerMotif(champMotifDotations, exige);
}

for (const identifiant of ['eleves-ecole', 'montant-alloue']) champAnnee(identifiant).addEventListener('value-change', actualiserMotifAnnee);

function dessinerDetail() {
  const detail = par('detail-annee');
  const v = vueAnnee;
  const liste = creer('dl', { class: 'detail-annee' });
  const ajouter = (terme, valeur) => liste.append(creer('dt', {}, terme), creer('dd', {}, valeur));
  const alloue = v.montantAlloueForce === null || v.montantAlloue === null
    ? euros(v.montantAlloue)
    : `${euros(v.montantAlloue)} (forcé, calcul : ${euros(v.montantCalcule)})`;
  ajouter('Montant alloué', alloue);
  ajouter('Administratif', euros(v.administratif));
  ajouter('À partager', euros(v.aPartager));
  ajouter('Tranche 1 (janvier, 75 %)', v.elevesTranche1Total > 0 || v.enveloppe1 === null ? euros(v.enveloppe1) : `${euros(v.enveloppe1)}, non répartie`);
  const enveloppe2 = v.enveloppe2 === null ? euros(null) : libelleEnveloppe2(v.enveloppe2, v.reversements);
  ajouter('Tranche 2 (septembre, 25 %)', v.tranche2Repartie || v.enveloppe2 === null ? enveloppe2 : `${enveloppe2}, non répartie`);
  const contenu = [liste];
  const ecart = ecartEffectifs(v.elevesTranche1Total, v.elevesEcole);
  if (ecart) contenu.push(creer('mg-message', { variant: 'warning' }, `Tranche 1 : ${ecart}.`));
  if (!v.complete) contenu.push(creer('mg-message', { variant: 'info' }, 'Saisissez le nombre d’élèves de l’école pour calculer les montants.'));
  detail.replaceChildren(...contenu);

  champAnnee('eleves-ecole').value = v.elevesEcole;
  champAnnee('montant-alloue').value = v.montantAlloueForce === null ? null : saisieEnEuros(v.montantAlloueForce);
  champAnnee('motif-annee').value = '';
  marquerMotif(champAnnee('motif-annee'), false);
}

let lignesDotations = [];

function champEffectif(identifiant, label, valeur, desactive) {
  const champ = creer('mg-input-numeric', { identifier: identifiant, label, 'label-hide': '', type: 'integer', min: '0' });
  if (desactive) champ.setAttribute('disabled', '');
  champ.value = valeur;
  return champ;
}

function ligneDotation(ligne) {
  const nom = `${ligne.prenom} ${ligne.nom}`;
  const tranche1 = champEffectif(`t1-${ligne.professeurId}`, `Élèves de ${nom} en tranche 1`, ligne.elevesTranche1, false);
  const tranche2 = champEffectif(`t2-${ligne.professeurId}`, `Élèves de ${nom} en tranche 2`, ligne.elevesTranche2, !ligne.actif);
  const report = creer('mg-input-checkbox', { identifier: `report-${ligne.professeurId}`, label: `Report du restant de ${nom}`, 'label-hide': '' });
  report.value = [{ title: `Reporter le restant de l’année précédente pour ${nom}`, value: ligne.reportActif }];
  for (const champ of [tranche1, tranche2, report]) champ.addEventListener('value-change', actualiserMotifDotations);

  const tr = creer('tr');
  const cellule = (contenu) => {
    const td = creer('td');
    td.append(contenu);
    return td;
  };
  tr.append(
    creer('td', {}, ligne.actif ? nom : `${nom} (inactif)`),
    cellule(tranche1),
    cellule(tranche2),
    cellule(report),
    creer('td', {}, euros(vueAnnee.complete ? ligne.part1 : null)),
    creer('td', {}, euros(vueAnnee.complete ? ligne.part2 : null)),
    creer('td', {}, `${enEuros(ligne.dotation)} €`),
  );
  return { tr, ligne, tranche1, tranche2, report };
}

function ligneTotal() {
  const somme = (champ) => vueAnnee.lignes.reduce((total, ligne) => total + ligne[champ], 0);
  const tr = creer('tr');
  tr.append(
    creer('th', { scope: 'row' }, 'Total'),
    creer('td', {}, String(vueAnnee.elevesTranche1Total)),
    creer('td', {}, String(vueAnnee.elevesTranche2Total)),
    creer('td'),
    creer('td', {}, euros(vueAnnee.complete ? somme('part1') : null)),
    creer('td', {}, euros(vueAnnee.complete ? somme('part2') : null)),
    creer('td', {}, `${enEuros(somme('dotation'))} €`),
  );
  return tr;
}

async function chargerDotations() {
  const annee = selecteurAnnee?.value;
  vueAnnee = null;
  tableDotations.replaceChildren();
  par('detail-annee').replaceChildren();
  if (!annee) return;
  par('lien-tranche2').setAttribute('href', `tranche2.html?annee=${encodeURIComponent(annee)}`);
  const vue = await appel('GET', `/api/annees/${encodeURIComponent(annee)}`);
  // Une réponse tardive d'une autre année ne remplace pas celle qu'on regarde.
  if (selecteurAnnee.value !== annee) return;
  vueAnnee = vue;
  dessinerDetail();
  lignesDotations = vue.lignes.map(ligneDotation);
  const lignes = lignesDotations.map(({ tr }) => tr);
  if (lignes.length > 0) lignes.push(ligneTotal());
  tableDotations.replaceChildren(construireTable(
    `Effectifs et dotations de l’année ${annee}`,
    ['Professeur', 'Élèves T1', 'Élèves T2', 'Report du restant', 'Tranche 1', 'Tranche 2', 'Dotation totale'],
    lignes,
    'Aucun professeur actif : ajoutez-en un ci-dessus.',
  ));
  champMotifDotations.value = '';
  marquerMotif(champMotifDotations, false);
}

formulaireAnnee.addEventListener('form-submit', async () => {
  if (!formulaireAnnee.valid || !vueAnnee) return;
  const annee = vueAnnee.annee;
  let corps;
  try {
    const eleves = lireEffectif(lireValeur(champAnnee('eleves-ecole')));
    corps = { montantAlloueForce: versCentimes(lireValeur(champAnnee('montant-alloue'))) };
    if (eleves !== null) corps.elevesEcole = eleves;
  } catch (erreur) {
    afficherErreur(erreur.message);
    return;
  }
  const motif = lireValeur(champAnnee('motif-annee')).trim();
  if (motif) corps.motif = motif;
  try {
    await appel('PUT', `/api/annees/${encodeURIComponent(annee)}`, corps);
    afficherMessage(`Calcul de l’année ${annee} enregistré.`, 'success');
    await chargerDotations();
  } catch (erreur) {
    afficherErreur(erreur.message);
  }
});

/** Le corps du PUT d'une ligne : seulement ce qui change, ou `null` si rien ne change. */
function corpsLigne({ ligne, tranche1, tranche2, report }) {
  const corps = {};
  const t1 = lireEffectif(lireValeur(tranche1));
  if (t1 !== ligne.elevesTranche1) corps.elevesTranche1 = t1;
  if (ligne.actif) {
    const t2 = lireEffectif(lireValeur(tranche2));
    if (t2 !== ligne.elevesTranche2) corps.elevesTranche2 = t2;
  }
  const reporte = reportSaisi(report, ligne);
  if (reporte !== ligne.reportActif) corps.reportActif = reporte;
  return Object.keys(corps).length === 0 ? null : corps;
}

formulaireDotations.addEventListener('form-submit', async () => {
  if (!formulaireDotations.valid || !vueAnnee) return;
  const annee = vueAnnee.annee;
  const motif = lireValeur(champMotifDotations).trim();
  let enregistrees = 0;
  try {
    for (const ligneSaisie of lignesDotations) {
      const nom = `${ligneSaisie.ligne.prenom} ${ligneSaisie.ligne.nom}`;
      let corps;
      try {
        corps = corpsLigne(ligneSaisie);
      } catch (erreur) {
        throw new Error(`${nom} : ${erreur.message}`);
      }
      if (corps === null) continue;
      if (motif) corps.motif = motif;
      await appel('PUT', `/api/dotations/${ligneSaisie.ligne.professeurId}?annee=${encodeURIComponent(annee)}`, corps);
      enregistrees += 1;
    }
  } catch (erreur) {
    afficherErreur(erreur.message);
    // Les lignes déjà enregistrées ont changé côté serveur ; sinon on garde la saisie pour la corriger.
    if (enregistrees > 0) await chargerDotations();
    return;
  }
  afficherMessage(enregistrees === 0 ? 'Aucun effectif n’a changé.' : `${enregistrees} ligne(s) enregistrée(s).`, 'success');
  await chargerDotations();
});

// ---------------------------------------------------------------- Démarrage

try {
  const reponse = await appel('GET', '/api/annees');
  anneeCourante = reponse.anneeCourante;
  const { annees } = reponse;
  // mg-input-select exige ses éléments dès l'insertion : on ne le crée qu'une fois les années connues.
  selecteurAnnee = creer('mg-input-select', { identifier: 'annee-dotations', label: 'Année', required: '' });
  selecteurAnnee.items = annees.map((annee) => ({ title: annee, value: annee }));
  selecteurAnnee.value = anneeCourante ?? annees.at(-1);
  selecteurAnnee.addEventListener('value-change', () => chargerDotations().catch((erreur) => afficherErreur(erreur.message)));
  par('zone-annee').append(selecteurAnnee);
  await chargerProfesseurs();
  await chargerDotations();
} catch (erreur) {
  afficherErreur(erreur.message);
}
