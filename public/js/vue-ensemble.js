import { appel, envoyerFormulaire } from './api.js';
import { afficherErreur, afficherMessage, afficherNavigation, creer, effacerMessages, exigerRole } from './commun.js';
import { saisieEnEuros, champsModifies, designerDepense, horsAnneeCourante, libelleEnveloppe2 } from './calculs.js';
import { TITRES_PROFESSEURS, cellule, celluleRestant, construireTable, euros, lignesProfesseur, nomComplet } from './tableau-professeurs.js';

const moi = await exigerRole('administrateur');
afficherNavigation('vue-ensemble', moi);

const par = (id) => document.getElementById(id);
const ouvrir = (modal) => modal.setAttribute('open', '');
const fermer = (modal) => modal.removeAttribute('open');
const messageDans = (zone, texte, variante = 'danger') => zone.replaceChildren(creer('mg-message', { variant: variante }, texte));

const zoneSynthese = par('synthese');
const modalModification = par('modal-modification');
const modalSuppression = par('modal-suppression');
const formulaire = par('formulaire-modification');
const champ = (identifiant) => formulaire.querySelector(`[identifier="${identifiant}"]`);
const [champDate, champLibelle, champMontant, champJustificatif] = ['modif-date', 'modif-libelle', 'modif-montant', 'modif-justificatif'].map(champ);

let selecteurAnnee = null;
let selecteurModifAnnee = null;
let selecteurModifProfesseur = null;
let anneeCourante = null;
/** Réponse de `GET /api/synthese` pour l'année affichée ; `null` tant qu'elle n'est pas arrivée. */
let synthese = null;
/** Le rechargement le plus récent gagne : une réponse tardive ne doit pas écraser des données plus fraîches. */
let numeroChargement = 0;
/** Professeurs dont le détail est déplié : il reste déplié quand la synthèse est rechargée. */
const deplies = new Set();
/** Dépense en cours de modification ou de suppression, avec son professeur et l'année où elle était affichée. */
let cible = null;

// ---------------------------------------------------------------- Dessin

/** Le libellé et la date sont dans le nom accessible : sur des dizaines de boutons « Modifier », ils les distinguent. */
function boutonDepense(texte, ligne, depense, rang, surClic) {
  const element = creer('mg-button', { variant: 'flat' }, texte);
  element.append(creer('span', { class: 'mg-u-visually-hidden' }, ` ${designerDepense(depense, nomComplet(ligne), rang + 1, ligne.depenses.length)}`));
  element.addEventListener('click', surClic);
  return element;
}

const actionsDepense = (ligne, depense, rang) => [
  boutonDepense('Modifier', ligne, depense, rang, () => demanderModification(ligne, depense)),
  boutonDepense('Supprimer', ligne, depense, rang, () => demanderSuppression(ligne, depense)),
];

const lignesDuProfesseur = (ligne) => lignesProfesseur(ligne, {
  estDeplie: (id) => deplies.has(id),
  surBascule: (id, ouvert) => (ouvert ? deplies.add(id) : deplies.delete(id)),
  actions: actionsDepense,
});

function dessiner() {
  par('bandeau-annee').replaceChildren();
  if (!synthese) {
    zoneSynthese.replaceChildren();
    return;
  }
  if (horsAnneeCourante(synthese.annee, anneeCourante)) {
    par('bandeau-annee').append(creer(
      'mg-message',
      { variant: 'warning' },
      `Vous consultez l’année ${synthese.annee}, qui n’est pas l’année courante (${anneeCourante}) : toute correction porte sur le passé.`,
    ));
  }
  const { lignes, totaux, repartition } = synthese;
  if (repartition?.complete) {
    const enveloppe2 = libelleEnveloppe2(repartition.enveloppe2, repartition.reversements ?? []);
    const tranche2 = repartition.tranche2Repartie ? enveloppe2 : `${enveloppe2}, répartie en septembre`;
    par('bandeau-annee').append(creer(
      'p',
      { class: 'aide' },
      `Montant alloué : ${euros(repartition.montantAlloue)}, dont ${euros(repartition.administratif)} pour l’école. À partager : ${euros(repartition.aPartager)}, soit ${euros(repartition.enveloppe1)} en tranche 1 et ${tranche2} en tranche 2.`,
    ));
  }
  if (lignes.length === 0) {
    zoneSynthese.replaceChildren(creer('p', {}, 'Aucune dotation ni dépense sur cette année.'));
    return;
  }
  const pied = creer('tr');
  pied.append(
    creer('th', { scope: 'row' }, 'Total'),
    cellule(euros(totaux.tranche1)),
    cellule(euros(totaux.tranche2)),
    cellule(euros(totaux.dotation)),
    cellule(euros(totaux.depense)),
    celluleRestant(totaux.restant),
  );
  zoneSynthese.replaceChildren(construireTable(
    `Dotations, dépenses et restants de l’année ${synthese.annee}`,
    TITRES_PROFESSEURS,
    lignes.flatMap(lignesDuProfesseur),
    pied,
  ));
}

// ---------------------------------------------------------------- Chargement

/** Relit la synthèse de l'année choisie. Tout ce qui s'affiche vient d'elle, jamais d'un calcul local. */
async function charger() {
  const rang = ++numeroChargement;
  synthese = null;
  dessiner();
  const annee = selecteurAnnee?.value;
  if (!annee) return;
  const reponse = await appel('GET', `/api/synthese?annee=${encodeURIComponent(annee)}`);
  if (rang !== numeroChargement) return;
  synthese = reponse;
  dessiner();
}

const recharger = () => charger().catch((erreur) => afficherErreur(erreur.message));

/** Après une écriture : le succès, puis la synthèse relue. */
async function terminerEcriture(succes) {
  effacerMessages();
  const zone = par('messages');
  zone.append(creer('mg-message', { variant: 'success' }, succes));
  try {
    await charger();
  } catch (erreur) {
    zone.append(creer('mg-message', { variant: 'danger' }, `L’opération a réussi, mais les données n’ont pas pu être relues : ${erreur.message}`));
  }
}

// ---------------------------------------------------------------- Modifier

function demanderModification(ligne, depense) {
  cible = { ligne, depense, annee: synthese.annee };
  par('modification-pour').textContent = `Dépense « ${depense.libelle} » de ${nomComplet(ligne)}, ${euros(depense.montant)}.`;
  par('messages-modification').replaceChildren();
  selecteurModifAnnee.value = synthese.annee;
  selecteurModifProfesseur.value = ligne.professeurId;
  champDate.value = depense.date;
  champLibelle.value = depense.libelle;
  champMontant.value = saisieEnEuros(depense.montant);
  champJustificatif.reset();
  ouvrir(modalModification);
}

par('annuler-modification').addEventListener('click', () => fermer(modalModification));

formulaire.addEventListener('form-submit', async () => {
  if (!cible || !formulaire.valid) return;
  const prise = cible;
  const { ligne, depense, annee } = prise;
  const zone = par('messages-modification');
  const fichier = champJustificatif.value?.[0] ?? champJustificatif.value;
  let modifications;
  try {
    modifications = champsModifies(
      { professeurId: ligne.professeurId, annee, date: depense.date, libelle: depense.libelle, montant: depense.montant },
      {
        professeurId: selecteurModifProfesseur.value,
        annee: selecteurModifAnnee.value,
        date: champDate.value,
        libelle: champLibelle.value,
        montant: champMontant.value,
      },
    );
  } catch (erreur) {
    messageDans(zone, erreur.message);
    return;
  }
  const donnees = new FormData();
  for (const [nom, valeur] of Object.entries(modifications)) donnees.append(nom, String(valeur));
  const nouveauFichier = fichier instanceof File;
  if (nouveauFichier) donnees.append('justificatif', fichier);
  if (Object.keys(modifications).length === 0 && !nouveauFichier) {
    messageDans(zone, 'Rien n’a été modifié.', 'info');
    return;
  }
  // Une seule requête en vol : un second envoi ne trouve plus de cible.
  cible = null;
  try {
    await envoyerFormulaire('PUT', `/api/depenses/${depense._id}`, donnees);
  } catch (erreur) {
    if (!cible) cible = prise;
    messageDans(zone, erreur.message);
    return;
  }
  fermer(modalModification);
  await terminerEcriture(`Dépense « ${modifications.libelle ?? depense.libelle} » modifiée.`);
});

// ---------------------------------------------------------------- Supprimer

function demanderSuppression(ligne, depense) {
  cible = { ligne, depense, annee: synthese.annee };
  par('suppression-texte').textContent = `Supprimer la dépense « ${depense.libelle} » de ${euros(depense.montant)} (${nomComplet(ligne)}) ?`;
  par('messages-suppression').replaceChildren();
  ouvrir(modalSuppression);
}

par('annuler-suppression').addEventListener('click', () => fermer(modalSuppression));

par('confirmer-suppression').addEventListener('click', async () => {
  if (!cible) return;
  const prise = cible;
  const { depense, annee } = prise;
  // Une seule requête en vol : un second clic ne trouve plus de cible.
  cible = null;
  try {
    await appel('DELETE', `/api/depenses/${depense._id}`);
  } catch (erreur) {
    if (!cible) cible = prise;
    messageDans(par('messages-suppression'), erreur.message);
    return;
  }
  fermer(modalSuppression);
  await terminerEcriture(`Dépense « ${depense.libelle} » (${euros(depense.montant)}) supprimée.`);
});

// ---------------------------------------------------------------- Démarrage

try {
  const [reponseAnnees, professeurs] = await Promise.all([appel('GET', '/api/annees'), appel('GET', '/api/professeurs')]);
  const { annees } = reponseAnnees;
  anneeCourante = reponseAnnees.anneeCourante ?? null;
  const itemsAnnees = annees.map((annee) => ({ title: annee, value: annee }));
  // mg-input-select exige ses éléments dès l'insertion : on ne les crée qu'une fois les données connues.
  selecteurAnnee = creer('mg-input-select', { identifier: 'annee', label: 'Année', required: '', 'label-on-top': '' });
  selecteurAnnee.items = itemsAnnees;
  const anneeInitiale = anneeCourante ?? annees.at(-1);
  if (anneeInitiale) selecteurAnnee.value = anneeInitiale;
  // mg-input-select signale aussi des valeurs nulles (initialisation) : seul un vrai choix recharge.
  selecteurAnnee.addEventListener('value-change', (evenement) => {
    if (evenement.detail) recharger();
  });
  par('zone-annee').append(selecteurAnnee);

  selecteurModifAnnee = creer('mg-input-select', {
    identifier: 'modif-annee',
    label: 'Année d’imputation',
    required: '',
    'label-on-top': '',
    'help-text': 'Changez l’année pour rattraper une facture imputée sur la mauvaise année.',
  });
  selecteurModifAnnee.items = itemsAnnees;
  selecteurModifProfesseur = creer('mg-input-select', { identifier: 'modif-professeur', label: 'Professeur', required: '', 'label-on-top': '' });
  selecteurModifProfesseur.items = professeurs.map((p) => ({ title: `${p.nom} ${p.prenom}`, value: p._id }));
  par('zone-modif-annee').append(selecteurModifAnnee);
  par('zone-modif-professeur').append(selecteurModifProfesseur);

  if (annees.length === 0) afficherMessage('Aucune année pour le moment : commencez par l’amorçage ou l’administration.', 'warning');
  else await charger();
} catch (erreur) {
  effacerMessages();
  afficherErreur(erreur.message);
}
