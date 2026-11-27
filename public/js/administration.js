import { appel } from './api.js';
import { afficherErreur, afficherMessage, afficherNavigation, creer, effacerMessages, enCentimes, enEuros, exigerRole } from './commun.js';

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

function bouton(libelle, surClic) {
  const element = creer('mg-button', { variant: 'flat' }, libelle);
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
    ? bouton('Réinitialiser le mot de passe', () => reinitialiser(professeur))
    : bouton('Créer un compte', () => demanderCreationCompte(professeur)));
  actions.append(professeur.actif
    ? bouton('Désactiver', () => demanderDesactivation(professeur))
    : bouton('Réactiver', () => changerEtat(professeur, true)));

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

function demanderDesactivation(professeur) {
  professeurADesactiver = professeur;
  const consequence = professeur.compte
    ? ' Son compte sera désactivé et il sera déconnecté immédiatement.'
    : '';
  par('desactivation-texte').textContent = `Désactiver ${professeur.prenom} ${professeur.nom} ?${consequence}`;
  ouvrir(modalDesactivation);
}
par('annuler-desactivation').addEventListener('click', () => fermer(modalDesactivation));
par('confirmer-desactivation').addEventListener('click', async () => {
  fermer(modalDesactivation);
  await changerEtat(professeurADesactiver, false);
});

// ---------------------------------------------------------------- Dotations

let selecteurAnnee = null;
const formulaireDotations = par('formulaire-dotations');
const tableDotations = par('table-dotations');

/** Saisie en euros → centimes ; zéro est admis ici (une dotation à 0 est légitime), pas dans `enCentimes`. */
function versCentimes(saisie) {
  const texte = String(saisie ?? '').trim();
  if (texte === '') return null;
  return /^0+(?:[.,]0{1,2})?$/.test(texte) ? 0 : enCentimes(texte);
}

/** `undefined` tant que la saisie n'est pas un montant lisible. */
function montantSaisi(champMontant) {
  try {
    return versCentimes(champMontant.value);
  } catch {
    return undefined;
  }
}

/** Le motif n'est demandé que si le montant d'une dotation existante change. */
function exigerMotifSiChange(montant, motif, dotation) {
  const change = montantSaisi(montant) !== dotation.montantInitial;
  if (change) {
    motif.removeAttribute('disabled');
    motif.setAttribute('required', '');
  } else {
    motif.setAttribute('disabled', '');
    motif.removeAttribute('required');
    motif.value = '';
  }
}

let lignesDotations = [];

function ligneDotation(professeur, dotation) {
  const nomComplet = `${professeur.prenom} ${professeur.nom}`;
  const montant = creer('mg-input-numeric', {
    identifier: `montant-${professeur._id}`,
    label: `Montant de la dotation de ${nomComplet} (en euros)`,
    'label-hide': '',
    type: 'decimal',
    'decimal-length': '2',
    min: '0',
    required: '',
  });
  const motif = creer('mg-input-text', {
    identifier: `motif-${professeur._id}`,
    label: `Motif de la modification pour ${nomComplet}`,
    'label-hide': '',
    placeholder: dotation ? 'Motif, si le montant change' : 'Non demandé à la création',
    disabled: '',
  });
  if (dotation) {
    montant.value = enEuros(dotation.montantInitial).replace(/\s/g, '').replace(',', '.');
    montant.addEventListener('value-change', () => exigerMotifSiChange(montant, motif, dotation));
  }

  let etatReport = 'Pas encore de dotation';
  if (dotation) etatReport = dotation.reportActif ? 'Reporté de l’année précédente' : 'Non reporté';

  const ligne = creer('tr');
  ligne.append(creer('td', {}, nomComplet), creer('td'), creer('td', {}, etatReport), creer('td'));
  ligne.children[1].append(montant);
  ligne.children[3].append(motif);
  return { ligne, professeur, dotation, montant, motif };
}

async function chargerDotations() {
  const annee = selecteurAnnee?.value;
  if (!annee) {
    tableDotations.replaceChildren();
    return;
  }
  const [liste, actifs] = await Promise.all([
    appel('GET', `/api/dotations?annee=${encodeURIComponent(annee)}`),
    appel('GET', '/api/professeurs?actifs=true'),
  ]);
  const parProfesseur = new Map(liste.map((dotation) => [dotation.professeurId, dotation]));
  lignesDotations = actifs.map((professeur) => ligneDotation(professeur, parProfesseur.get(professeur._id)));
  tableDotations.replaceChildren(construireTable(
    `Dotations de l’année ${annee}`,
    ['Professeur', 'Montant (€)', 'Report', 'Motif'],
    lignesDotations.map(({ ligne }) => ligne),
    'Aucun professeur actif : ajoutez-en un ci-dessus.',
  ));
}

formulaireDotations.addEventListener('form-submit', async () => {
  if (!formulaireDotations.valid) return;
  const annee = selecteurAnnee.value;
  let enregistrees = 0;
  try {
    for (const { professeur, dotation, montant, motif } of lignesDotations) {
      const centimes = versCentimes(montant.value);
      if (centimes === null || (dotation && centimes === dotation.montantInitial)) continue;
      // Le report se décide à la clôture : on renvoie l'état connu, sans le toucher. Pas de motif à la création.
      const corps = { montantInitial: centimes, reportActif: dotation?.reportActif ?? false };
      if (dotation) corps.motif = motif.value;
      await appel('PUT', `/api/dotations/${professeur._id}?annee=${encodeURIComponent(annee)}`, corps);
      enregistrees += 1;
    }
  } catch (erreur) {
    afficherErreur(erreur.message);
    // Les lignes déjà enregistrées ont changé côté serveur ; sinon on garde la saisie pour la corriger.
    if (enregistrees > 0) await chargerDotations();
    return;
  }
  afficherMessage(enregistrees === 0 ? 'Aucune dotation n’a changé.' : `${enregistrees} dotation(s) enregistrée(s).`, 'success');
  await chargerDotations();
});

par('vers-cloture').addEventListener('click', () => location.assign('cloture.html'));

// ---------------------------------------------------------------- Démarrage

try {
  const { annees, anneeCourante } = await appel('GET', '/api/annees');
  // mg-input-select exige ses éléments dès l'insertion : on ne le crée qu'une fois les années connues.
  selecteurAnnee = creer('mg-input-select', { identifier: 'annee-dotations', label: 'Année scolaire', required: '' });
  selecteurAnnee.items = annees.map((annee) => ({ title: annee, value: annee }));
  selecteurAnnee.value = anneeCourante ?? annees.at(-1);
  selecteurAnnee.addEventListener('value-change', () => chargerDotations().catch((erreur) => afficherErreur(erreur.message)));
  par('zone-annee').append(selecteurAnnee);
  await chargerProfesseurs();
  await chargerDotations();
} catch (erreur) {
  afficherErreur(erreur.message);
}
