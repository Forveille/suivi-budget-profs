import { creer } from './commun.js';

/**
 * L'encart d'un solde ou d'un budget (Mon espace, Saisir une dépense, École, Extra-scolaire) : une liste
 * alignée, libellés à gauche et montants à droite, dont la dernière ligne (Restant, Reste) est mise en valeur
 * sous un trait. Lecture seule.
 * @param {{ lignes: Array<[string, string]>, final?: { libelle: string, valeur: string, alerte?: boolean } | null,
 *   notes?: Element[] }} contenu `notes` : ce qui suit la liste (message d'avertissement, lien)
 * @returns {HTMLElement} une `mg-card`
 */
export function encartMontants({ lignes, final = null, notes = [] }) {
  const liste = creer('dl', { class: 'solde__liste' });
  const ajouter = (classe, libelle, valeur) => {
    const ligne = creer('div', { class: classe });
    ligne.append(creer('dt', {}, libelle), creer('dd', {}, valeur));
    liste.append(ligne);
    return ligne;
  };
  for (const [libelle, valeur] of lignes) ajouter('solde__ligne', libelle, valeur);
  if (final) {
    const ligne = ajouter('solde__ligne solde__ligne--final', final.libelle, final.valeur);
    // Un restant négatif passe en couleur d'alerte du design system.
    if (final.alerte) ligne.querySelector('dd').classList.add('solde__alerte');
  }
  const carte = creer('mg-card', { class: 'solde' });
  carte.append(liste, ...notes);
  return carte;
}
