import { creer } from './commun.js';

/**
 * Aperçu d'un justificatif sans le télécharger : une fenêtre qui affiche l'image (ajustée, ou en taille
 * réelle d'un clic) ou le PDF (visionneuse du navigateur). Lecture seule : rien n'est jamais écrit.
 */

/** Même règle que le serveur (`typeApercu`) : l'extension ; Word et Excel restent en téléchargement. */
const AFFICHABLE = /\.(?:pdf|png|jpe?g)$/i;

/** Le justificatif peut-il s'afficher dans la page ? */
export const peutApercevoir = (document) => Boolean(document && AFFICHABLE.test(document.nomOrigine ?? ''));

let modal = null;
let zone = null;
let lienTelechargement = null;
let lienEnGrand = null;

/** Une seule fenêtre pour toute la page, créée au premier aperçu. */
function preparerFenetre() {
  if (modal) return;
  modal = creer('mg-modal', { 'close-button': '', 'modal-title': 'Justificatif' });
  zone = creer('div', { class: 'apercu' });
  // La fenêtre du design system a une largeur fixe : « Ouvrir en grand » affiche le justificatif seul dans un onglet.
  lienEnGrand = creer('a', { slot: 'actions', target: '_blank', rel: 'noopener' }, 'Ouvrir en grand');
  lienEnGrand.classList.add('apercu__action');
  lienTelechargement = creer('a', { slot: 'actions', class: 'apercu__action' }, 'Télécharger');
  const fermer = creer('mg-button', { slot: 'actions', variant: 'flat', type: 'button' }, 'Fermer');
  fermer.addEventListener('click', () => modal.removeAttribute('open'));
  // Fermée, la fenêtre se vide : un PDF ne reste pas chargé en arrière-plan.
  modal.addEventListener('component-hide', () => zone.replaceChildren());
  modal.append(zone, lienEnGrand, lienTelechargement, fermer);
  document.body.append(modal);
}

function contenuImage(source, nomOrigine) {
  const image = creer('img', { class: 'apercu__image', src: source, alt: `Justificatif ${nomOrigine}` });
  // La loupe : un bouton (donc au clavier aussi) qui bascule entre « ajustée » et « taille réelle ».
  const loupe = creer('button', { type: 'button', class: 'apercu__loupe', 'aria-pressed': 'false', title: 'Voir en taille réelle' });
  loupe.append(image);
  loupe.addEventListener('click', () => {
    const tailleReelle = zone.classList.toggle('apercu--taille-reelle');
    loupe.setAttribute('aria-pressed', String(tailleReelle));
    loupe.title = tailleReelle ? 'Ajuster à la fenêtre' : 'Voir en taille réelle';
  });
  return [creer('p', { class: 'aide' }, 'Cliquez sur l’image pour la voir en taille réelle, et encore pour l’ajuster.'), loupe];
}

/**
 * Ouvre l'aperçu d'un justificatif.
 * @param {string} adresse l'adresse de téléchargement du justificatif (`…/document`)
 * @param {string} nomOrigine son nom, affiché en titre
 */
export function ouvrirApercu(adresse, nomOrigine) {
  preparerFenetre();
  const source = `${adresse}?apercu=1`;
  zone.classList.remove('apercu--taille-reelle');
  modal.setAttribute('modal-title', nomOrigine);
  if (/\.pdf$/i.test(nomOrigine)) {
    zone.replaceChildren(creer('iframe', { class: 'apercu__pdf', src: source, title: `Aperçu de ${nomOrigine}` }));
  } else {
    zone.replaceChildren(...contenuImage(source, nomOrigine));
  }
  lienEnGrand.setAttribute('href', source);
  lienTelechargement.setAttribute('href', adresse);
  modal.setAttribute('open', '');
}

/** Le bouton « Voir » d'un justificatif, à placer à côté de son lien « Télécharger ». */
export function boutonApercu(adresse, nomOrigine) {
  const bouton = creer('mg-button', { variant: 'flat', type: 'button' }, 'Voir');
  bouton.append(creer('span', { class: 'mg-u-visually-hidden' }, ` le justificatif ${nomOrigine}`));
  bouton.addEventListener('click', () => ouvrirApercu(adresse, nomOrigine));
  return bouton;
}
