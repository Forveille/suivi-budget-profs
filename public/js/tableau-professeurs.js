import { creer, enEuros } from './commun.js';
import { decrireDotation } from './calculs.js';
import { boutonApercu, peutApercevoir } from './apercu.js';

/**
 * Tableau des dotations et dépenses par professeur, partagé par la vue d'ensemble (tous les
 * professeurs, avec Modifier / Supprimer) et la saisie (le seul professeur choisi, en lecture).
 */

export const TITRES_PROFESSEURS = ['Professeur', 'Tranche 1', 'Tranche 2', 'Dotation', 'Dépensé', 'Restant'];
const COLONNES_DEPENSES = ['Date', 'Libellé', 'Montant', 'Justificatif'];

export const nomComplet = (ligne) => `${ligne.prenom} ${ligne.nom}`;
export const euros = (centimes) => `${enEuros(centimes)} €`;
export const cellule = (texte) => creer('td', {}, texte);

/** Un `mg-table` portant sa table native : il lui faut sa table dès l'insertion, d'où sa création ici. */
export function construireTable(legende, titres, lignes, pied) {
  const conteneur = creer('mg-table', { 'full-width': '', class: 'tableau-professeurs' });
  const table = creer('table');
  table.append(creer('caption', {}, legende));
  const entete = creer('tr');
  for (const titre of titres) entete.append(creer('th', { scope: 'col' }, titre));
  const enTete = creer('thead');
  enTete.append(entete);
  const corps = creer('tbody');
  corps.append(...lignes);
  table.append(enTete, corps);
  if (pied) {
    const tfoot = creer('tfoot');
    tfoot.append(pied);
    table.append(tfoot);
  }
  conteneur.append(table);
  return conteneur;
}

// La table vit dans le shadow DOM de mg-table, qui réécrit le `part` des cellules : seul un `part` posé sur un enfant de la cellule survit.
export function celluleRestant(restant) {
  const td = creer('td');
  td.append(restant < 0 ? creer('span', { part: 'restant-negatif' }, euros(restant)) : document.createTextNode(euros(restant)));
  return td;
}

function ligneDepense(ligne, depense, rang, actions) {
  const justificatif = cellule('');
  if (depense.document) {
    const adresse = `/api/depenses/${depense._id}/document`;
    if (peutApercevoir(depense.document)) justificatif.append(boutonApercu(adresse, depense.document.nomOrigine), ' ');
    justificatif.append(creer('a', { href: adresse }, `Télécharger ${depense.document.nomOrigine}`));
  } else {
    justificatif.append(document.createTextNode('aucun justificatif'));
  }
  const tr = creer('tr');
  tr.append(cellule(depense.date), cellule(depense.libelle), cellule(euros(depense.montant)), justificatif);
  if (actions) {
    const conteneur = creer('div', { class: 'actions-ligne' });
    conteneur.append(...actions(ligne, depense, rang));
    const celluleActions = creer('td');
    celluleActions.append(conteneur);
    tr.append(celluleActions);
  }
  return tr;
}

function detailDepenses(ligne, { estDeplie, surBascule, actions }) {
  const details = creer('mg-details', {
    'toggle-opened': `Masquer les dépenses de ${nomComplet(ligne)}`,
    'toggle-closed': `Afficher les dépenses de ${nomComplet(ligne)}`,
  });
  if (estDeplie(ligne.professeurId)) details.setAttribute('expanded', '');
  details.addEventListener('expanded-change', (evenement) => surBascule(ligne.professeurId, Boolean(evenement.detail)));
  const nombre = ligne.depenses.length;
  details.append(creer('span', { slot: 'summary' }, `Dépenses de ${nomComplet(ligne)} (${nombre})`));
  const contenu = creer('div', { slot: 'details' });
  if (nombre === 0) {
    contenu.append(creer('p', {}, 'Aucune dépense sur cette année.'));
  } else {
    contenu.append(construireTable(
      `Dépenses de ${nomComplet(ligne)}`,
      actions ? [...COLONNES_DEPENSES, 'Actions'] : COLONNES_DEPENSES,
      ligne.depenses.map((depense, rang) => ligneDepense(ligne, depense, rang, actions)),
    ));
  }
  details.append(contenu);
  return details;
}

/**
 * La ligne d'un professeur, puis la ligne qui déplie ses dépenses.
 * @param {object} ligne ligne de `GET /api/synthese`
 * @param {{ estDeplie: (id: string) => boolean, surBascule: (id: string, ouvert: boolean) => void,
 *           actions?: ((ligne: object, depense: object, rang: number) => Element[]) | null }} options
 *   sans `actions`, le détail n'a pas de colonne Actions
 */
export function lignesProfesseur(ligne, { estDeplie, surBascule, actions = null }) {
  const principale = creer('tr');
  const nom = cellule(nomComplet(ligne));
  if (!ligne.actif) nom.append(' (inactif)');
  principale.append(nom, cellule(euros(ligne.tranche1)), cellule(euros(ligne.tranche2)), cellule(decrireDotation(ligne)), cellule(euros(ligne.depense)), celluleRestant(ligne.restant));
  const detail = creer('tr');
  const celluleDetail = creer('td', { colspan: String(TITRES_PROFESSEURS.length) });
  celluleDetail.append(detailDepenses(ligne, { estDeplie, surBascule, actions }));
  detail.append(celluleDetail);
  return [principale, detail];
}
