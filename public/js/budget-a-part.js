import { appel, envoyerFormulaire } from './api.js';
import { afficherErreur, afficherMessage, afficherNavigation, creer, effacerMessages, enEuros, exigerRole } from './commun.js';
import { champsModifies, dateDuJour, depasseLeRestant, saisieEnEuros, versCentimes } from './calculs.js';
import { boutonApercu, peutApercevoir } from './apercu.js';
import { encartMontants } from './encart.js';

const majuscule = (texte) => texte.charAt(0).toUpperCase() + texte.slice(1);

/**
 * Page d'un budget à part (école, extra-scolaire) : choix de l'année, carte budget / dépensé / reste,
 * saisie, liste avec total, modification et suppression. Chaque page ne fait que l'appeler avec ses réglages.
 * @param {{ page: string, prefixe: string, budget: string, depenses: string, depense: string }} reglages
 *   `page` : clé du menu ; `prefixe` : adresses `/api/<prefixe>` ; les libellés en minuscules,
 *   ex. `budget: 'budget de l’école'`, `depenses: 'dépenses de l’école'`, `depense: 'dépense de l’école'`
 */
export async function demarrerBudgetAPart({ page, prefixe, budget: libelleBudget, depenses: libelleDepenses, depense: libelleDepense }) {
  const moi = await exigerRole('administrateur');
  afficherNavigation(page, moi);

  const par = (id) => document.getElementById(id);
  const ouvrir = (modal) => modal.setAttribute('open', '');
  const fermer = (modal) => modal.removeAttribute('open');
  const messageDans = (zone, texte, variante = 'danger') => zone.replaceChildren(creer('mg-message', { variant: variante }, texte));
  const euros = (centimes) => `${enEuros(centimes)} €`;

  const formulaireSaisie = par('formulaire-depense');
  const champSaisie = (identifiant) => formulaireSaisie.querySelector(`[identifier="${identifiant}"]`);
  const [date, libelle, montant, justificatif] = ['date', 'libelle', 'montant', 'justificatif'].map(champSaisie);
  const zoneBudget = par('budget');
  const zoneListe = par('liste');
  const zoneDepassement = par('avertissement-depassement');

  const modalModification = par('modal-modification');
  const modalSuppression = par('modal-suppression');
  const formulaireModif = par('formulaire-modification');
  const champModif = (identifiant) => formulaireModif.querySelector(`[identifier="${identifiant}"]`);
  const [modifDate, modifLibelle, modifMontant, modifJustificatif] = ['modif-date', 'modif-libelle', 'modif-montant', 'modif-justificatif'].map(champModif);

  let selecteurAnnee = null;
  let selecteurModifAnnee = null;
  /** Réponse de `GET /api/${prefixe}` pour l'année affichée ; `null` tant qu'elle n'est pas arrivée. */
  let vue = null;
  /** Le rechargement le plus récent gagne : une réponse tardive ne doit pas écraser des données plus fraîches. */
  let numeroChargement = 0;
  /** Dépense en cours de modification ou de suppression. */
  let cible = null;

  // ---------------------------------------------------------------- Dessin

  function dessinerBudget() {
    if (!vue) {
      zoneBudget.replaceChildren();
      return;
    }
    const titre = `${majuscule(libelleBudget)} ${vue.annee}`;
    if (vue.budget === null) {
      zoneBudget.replaceChildren(encartMontants({
        lignes: [[titre, 'non calculé'], ['Déjà dépensé', euros(vue.depense)]],
        notes: [
          creer('p', {}, 'Saisissez le nombre d’élèves de l’école dans l’administration pour calculer ce budget.'),
          creer('a', { href: 'administration.html' }, 'Aller à l’administration'),
        ],
      }));
      return;
    }
    zoneBudget.replaceChildren(encartMontants({
      lignes: [
        [vue.taux === null ? titre : `${titre} (${euros(vue.taux)} par élève)`, euros(vue.budget)],
        ['Déjà dépensé', euros(vue.depense)],
      ],
      final: { libelle: 'Reste', valeur: euros(vue.reste), alerte: vue.reste < 0 },
      notes: vue.reste < 0 ? [creer('mg-message', { variant: 'warning' }, `Le ${libelleBudget} est dépassé de ${euros(-vue.reste)}.`)] : [],
    }));
  }

  function dessinerDepassement() {
    if (!vue || vue.reste === null || !depasseLeRestant(montant.value, vue.reste)) {
      zoneDepassement.replaceChildren();
      return;
    }
    const texte = vue.reste <= 0
      ? `Le ${libelleBudget} est déjà dépassé de ${euros(-vue.reste)}. Vous pouvez enregistrer la dépense : elle s’ajoutera au dépassement.`
      : `Ce montant dépasse le reste du ${libelleBudget} (${euros(vue.reste)}). Vous pouvez enregistrer la dépense : le reste deviendra négatif.`;
    zoneDepassement.replaceChildren(creer('mg-message', { variant: 'warning' }, texte));
  }

  const cellule = (texte) => creer('td', {}, texte);

  /** Le libellé, la date et le montant sont dans le nom accessible : ils distinguent les boutons « Modifier » entre eux. */
  function bouton(texte, depense, rang, surClic) {
    const element = creer('mg-button', { variant: 'flat' }, texte);
    element.append(creer('span', { class: 'mg-u-visually-hidden' }, ` la dépense « ${depense.libelle} » du ${depense.date}, ${euros(depense.montant)} (${rang + 1} sur ${vue.depenses.length})`));
    element.addEventListener('click', surClic);
    return element;
  }

  function ligneDepense(depense, rang) {
    const piece = creer('td');
    if (depense.document) {
      const adresse = `/api/${prefixe}/depenses/${depense._id}/document`;
      if (peutApercevoir(depense.document)) piece.append(boutonApercu(adresse, depense.document.nomOrigine), ' ');
      piece.append(creer('a', { href: adresse }, `Télécharger ${depense.document.nomOrigine}`));
    } else {
      piece.append(document.createTextNode('aucun justificatif'));
    }
    const actions = creer('div', { class: 'actions-ligne' });
    actions.append(
      bouton('Modifier', depense, rang, () => demanderModification(depense)),
      bouton('Supprimer', depense, rang, () => demanderSuppression(depense)),
    );
    const celluleActions = creer('td');
    celluleActions.append(actions);
    const tr = creer('tr');
    tr.append(cellule(depense.date), cellule(depense.libelle), cellule(euros(depense.montant)), piece, celluleActions);
    return tr;
  }

  function dessinerListe() {
    if (!vue) {
      zoneListe.replaceChildren();
      return;
    }
    const titre = creer('h2', {}, `${majuscule(libelleDepenses)} ${vue.annee}`);
    if (vue.depenses.length === 0) {
      zoneListe.replaceChildren(titre, creer('p', {}, `Aucune ${libelleDepense} enregistrée sur cette année.`));
      return;
    }
    // mg-table exige sa table native dès l'insertion : elle est construite avant.
    const conteneur = creer('mg-table', { 'full-width': '', class: 'tableau-rose' });
    const table = creer('table');
    table.append(creer('caption', { class: 'mg-u-visually-hidden' }, `${majuscule(libelleDepenses)} ${vue.annee}`));
    const entete = creer('tr');
    for (const nom of ['Date', 'Libellé', 'Montant', 'Justificatif', 'Actions']) entete.append(creer('th', { scope: 'col' }, nom));
    const thead = creer('thead');
    thead.append(entete);
    const tbody = creer('tbody');
    tbody.append(...vue.depenses.map(ligneDepense));
    const total = creer('tr');
    total.append(creer('th', { scope: 'row', colspan: '2' }, 'Total'), cellule(euros(vue.depense)), cellule(''), cellule(''));
    const tfoot = creer('tfoot');
    tfoot.append(total);
    table.append(thead, tbody, tfoot);
    conteneur.append(table);
    zoneListe.replaceChildren(titre, conteneur);
  }

  function dessiner() {
    dessinerBudget();
    dessinerDepassement();
    dessinerListe();
  }

  async function charger() {
    const rang = ++numeroChargement;
    vue = null;
    dessiner();
    const reponse = await appel('GET', `/api/${prefixe}?annee=${encodeURIComponent(selecteurAnnee.value)}`);
    if (rang !== numeroChargement) return;
    vue = reponse;
    dessiner();
  }

  const recharger = () => charger().catch((erreur) => afficherErreur(erreur.message));

  /** Après une écriture réussie : relit la page et dit ce qui s'est passé. */
  async function terminerEcriture(message) {
    try {
      await charger();
    } catch (erreur) {
      afficherMessage(`${message} Les données n’ont pas pu être relues : ${erreur.message}`, 'warning');
      return;
    }
    afficherMessage(message, 'success');
  }

  // ---------------------------------------------------------------- Saisir

  montant.addEventListener('value-change', dessinerDepassement);

  formulaireSaisie.addEventListener('form-submit', async () => {
    if (!selecteurAnnee) {
      afficherErreur('La page n’a pas pu se charger : rechargez-la avant de saisir une dépense.');
      return;
    }
    if (!formulaireSaisie.valid) return;
    let centimes;
    try {
      centimes = versCentimes(montant.value);
      if (!centimes) throw new Error('Le montant doit être strictement positif.');
    } catch (erreur) {
      afficherErreur(erreur.message);
      return;
    }
    const texte = libelle.value.trim();
    const donnees = new FormData();
    donnees.append('annee', selecteurAnnee.value);
    donnees.append('date', date.value);
    donnees.append('libelle', texte);
    donnees.append('montant', String(centimes));
    const fichier = justificatif.value?.[0] ?? justificatif.value;
    if (fichier instanceof File) donnees.append('justificatif', fichier);
    try {
      await envoyerFormulaire('POST', `/api/${prefixe}/depenses`, donnees);
    } catch (erreur) {
      afficherErreur(erreur.message);
      return;
    }
    libelle.reset();
    montant.reset();
    justificatif.reset();
    date.value = dateDuJour(new Date());
    await terminerEcriture(`${majuscule(libelleDepense)} enregistrée : « ${texte} », ${euros(centimes)}.`);
  });

  // ---------------------------------------------------------------- Modifier

  function demanderModification(depense) {
    cible = depense;
    par('modification-pour').textContent = `Dépense « ${depense.libelle} », ${euros(depense.montant)}.`;
    par('messages-modification').replaceChildren();
    selecteurModifAnnee.value = depense.annee;
    modifDate.value = depense.date;
    modifLibelle.value = depense.libelle;
    modifMontant.value = saisieEnEuros(depense.montant);
    modifJustificatif.reset();
    ouvrir(modalModification);
  }

  par('annuler-modification').addEventListener('click', () => fermer(modalModification));

  formulaireModif.addEventListener('form-submit', async () => {
    if (!cible || !formulaireModif.valid) return;
    const depense = cible;
    const zone = par('messages-modification');
    let modifications;
    try {
      modifications = champsModifies(
        { annee: depense.annee, date: depense.date, libelle: depense.libelle, montant: depense.montant },
        { annee: selecteurModifAnnee.value, date: modifDate.value, libelle: modifLibelle.value, montant: modifMontant.value },
      );
    } catch (erreur) {
      messageDans(zone, erreur.message);
      return;
    }
    const donnees = new FormData();
    for (const [nom, valeur] of Object.entries(modifications)) donnees.append(nom, String(valeur));
    const fichier = modifJustificatif.value?.[0] ?? modifJustificatif.value;
    const nouveauFichier = fichier instanceof File;
    if (nouveauFichier) donnees.append('justificatif', fichier);
    if (Object.keys(modifications).length === 0 && !nouveauFichier) {
      messageDans(zone, 'Rien n’a été modifié.', 'info');
      return;
    }
    // Une seule requête en vol : un second envoi ne trouve plus de cible.
    cible = null;
    try {
      await envoyerFormulaire('PUT', `/api/${prefixe}/depenses/${depense._id}`, donnees);
    } catch (erreur) {
      if (!cible) cible = depense;
      messageDans(zone, erreur.message);
      return;
    }
    fermer(modalModification);
    await terminerEcriture(`Dépense « ${modifications.libelle ?? depense.libelle} » modifiée.`);
  });

  // ---------------------------------------------------------------- Supprimer

  function demanderSuppression(depense) {
    cible = depense;
    par('suppression-texte').textContent = `Supprimer la dépense « ${depense.libelle} » de ${euros(depense.montant)} ?`;
    par('messages-suppression').replaceChildren();
    ouvrir(modalSuppression);
  }

  par('annuler-suppression').addEventListener('click', () => fermer(modalSuppression));

  par('confirmer-suppression').addEventListener('click', async () => {
    if (!cible) return;
    const depense = cible;
    // Une seule requête en vol : un second clic ne trouve plus de cible.
    cible = null;
    try {
      await appel('DELETE', `/api/${prefixe}/depenses/${depense._id}`);
    } catch (erreur) {
      if (!cible) cible = depense;
      messageDans(par('messages-suppression'), erreur.message);
      return;
    }
    fermer(modalSuppression);
    await terminerEcriture(`Dépense « ${depense.libelle} » (${euros(depense.montant)}) supprimée.`);
  });

  // ---------------------------------------------------------------- Démarrage

  try {
    const { annees, anneeCourante } = await appel('GET', '/api/annees');
    const items = annees.map((annee) => ({ title: annee, value: annee }));
    // mg-input-select exige ses éléments dès l'insertion : on ne les crée qu'une fois les données connues.
    selecteurAnnee = creer('mg-input-select', { identifier: 'annee', label: 'Année', required: '', 'label-on-top': '' });
    selecteurAnnee.items = items;
    const anneeInitiale = anneeCourante ?? annees.at(-1);
    if (anneeInitiale) selecteurAnnee.value = anneeInitiale;
    selecteurAnnee.addEventListener('value-change', recharger);
    par('zone-annee').append(selecteurAnnee);
    selecteurModifAnnee = creer('mg-input-select', { identifier: 'modif-annee', label: 'Année d’imputation', required: '', 'label-on-top': '' });
    selecteurModifAnnee.items = items;
    par('zone-modif-annee').append(selecteurModifAnnee);
    date.value = dateDuJour(new Date());
    if (anneeInitiale) await charger();
    else afficherMessage('Aucune année n’est encore définie : créez-la dans l’administration.', 'warning');
  } catch (erreur) {
    effacerMessages();
    afficherErreur(erreur.message);
  }
}
