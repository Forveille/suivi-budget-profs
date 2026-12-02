import { appel } from './api.js';

const ESPACES = /[   ]/g;
const FORMAT_MONTANT = /^(\d+)(?:[.,](\d{1,2}))?$/;
const DELAI_RETOUR_ACCUEIL_MS = 3000;

/** Convertit une saisie en euros (« 1 234,50 ») en centimes entiers, strictement positifs. */
export function enCentimes(saisie) {
  const texte = typeof saisie === 'number' ? String(saisie) : saisie;
  if (typeof texte !== 'string') throw new Error('Montant invalide.');
  const correspondance = FORMAT_MONTANT.exec(texte.replace(ESPACES, ''));
  if (!correspondance) throw new Error(`Montant invalide : « ${texte} ».`);
  const [, euros, decimales = ''] = correspondance;
  const centimes = Number(euros) * 100 + Number(decimales.padEnd(2, '0'));
  if (!Number.isSafeInteger(centimes) || centimes <= 0) throw new Error('Le montant doit être strictement positif.');
  return centimes;
}

/** Affiche des centimes en euros : espace insécable entre les milliers, virgule décimale. */
export function enEuros(centimes) {
  if (!Number.isSafeInteger(centimes)) throw new Error('Montant en centimes invalide.');
  const signe = centimes < 0 ? '-' : '';
  const absolu = Math.abs(centimes);
  const euros = String(Math.floor(absolu / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const reste = String(absolu % 100).padStart(2, '0');
  return `${signe}${euros},${reste}`;
}

/** Crée un élément avec ses attributs et son texte (jamais de HTML interprété). */
export function creer(balise, attributs = {}, texte = '') {
  const element = document.createElement(balise);
  for (const [nom, valeur] of Object.entries(attributs)) element.setAttribute(nom, valeur);
  element.textContent = texte;
  return element;
}

/** Affiche un message dans la zone `#messages`, à la place de ceux qui s'y trouvent. */
export function afficherMessage(message, variante) {
  const zone = document.getElementById('messages');
  zone.replaceChildren(creer('mg-message', { variant: variante }, message));
}

/** Affiche une erreur à l'usager : le message de l'API, jamais une trace technique. */
export function afficherErreur(message) {
  afficherMessage(message, 'danger');
}

/** Efface la zone `#messages`. */
export function effacerMessages() {
  document.getElementById('messages').replaceChildren();
}

/** Se déconnecte, puis revient à l'écran de connexion quoi qu'il arrive. */
async function seDeconnecter() {
  try {
    await appel('POST', '/api/deconnexion');
  } finally {
    location.replace('connexion.html');
  }
}

/** Laisse le temps d'aller du parent à son sous-menu sans qu'il se referme. */
const DELAI_FERMETURE_SOUS_MENU_MS = 250;

/**
 * mg-menu-item n'ouvre son sous-menu qu'au clic (ou au clavier) : on l'ouvre aussi au survol.
 * Le sous-menu est un enfant du parent, donc le survoler ne déclenche pas `mouseleave`.
 */
function ouvrirAuSurvol(parent) {
  let minuteur = null;
  parent.addEventListener('mouseenter', () => {
    clearTimeout(minuteur);
    parent.expanded = true;
  });
  parent.addEventListener('mouseleave', () => {
    minuteur = setTimeout(() => {
      parent.expanded = false;
    }, DELAI_FERMETURE_SOUS_MENU_MS);
  });
}

/** Menu du gestionnaire : une entrée à `enfants` est un parent sans lien, qui ouvre son sous-menu. */
export const ENTREES_ADMINISTRATEUR = [
  { page: 'index', href: 'index.html', libelle: 'Accueil' },
  {
    libelle: 'Professeurs',
    enfants: [
      { page: 'saisie', href: 'saisie.html', libelle: 'Saisir une dépense' },
      { page: 'vue-ensemble', href: 'vue-ensemble.html', libelle: 'Vue d’ensemble' },
    ],
  },
  { page: 'administratif', href: 'administratif.html', libelle: 'École' },
  { page: 'extra-scolaire', href: 'extra-scolaire.html', libelle: 'Extra-scolaire' },
  {
    libelle: 'Administration de l’année',
    enfants: [
      { page: 'administration', href: 'administration.html', libelle: 'Paramétrer les professeurs et l’année en cours' },
      { page: 'tranche2', href: 'tranche2.html', libelle: 'Tranche 2 de l’année en cours' },
      { page: 'cloture', href: 'cloture.html', libelle: 'Création de la nouvelle année' },
    ],
  },
];

const ENTREES_PROFESSEUR = [
  { page: 'mon-espace', href: 'mon-espace.html', libelle: 'Mon espace' },
];

/** Sous le nom de l'usager connecté, dans l'en-tête, quel que soit son rôle. */
export const ENTREES_USAGER = [
  { page: 'mot-de-passe', href: 'mot-de-passe.html', libelle: 'Mot de passe' },
];

/**
 * Remplit l'identité (nom + déconnexion) et le menu, limité à ce que le rôle permet.
 * Ce n'est pas une mesure de sécurité (l'API refuse de toute façon) : c'est de la clarté.
 * @param {string} pageActive nom de la page sans extension, ex. `'index'`
 * @param {{ nomAffiche: string, role: string }} moi
 */
export function afficherNavigation(pageActive, moi) {
  const identite = document.getElementById('identite');
  const deconnexion = creer('mg-button', { variant: 'flat' }, 'Se déconnecter');
  deconnexion.addEventListener('click', seDeconnecter);
  const menuUsager = construireMenu('Compte de l’usager connecté', [{ libelle: moi.nomAffiche, enfants: ENTREES_USAGER }], pageActive);
  identite.replaceChildren(menuUsager, deconnexion);

  const entrees = moi.role === 'administrateur' ? ENTREES_ADMINISTRATEUR : ENTREES_PROFESSEUR;
  document.getElementById('navigation').replaceChildren(construireMenu('Pages de l’application', entrees, pageActive));
}

/** Un mg-menu horizontal ; une entrée à `enfants` est un parent sans lien qui déroule un sous-menu vertical. */
function construireMenu(label, entrees, pageActive) {
  const menu = creer('mg-menu', { label });
  const statut = (actif) => (actif ? 'active' : 'visible');
  const item = (entree, actif) => {
    const element = creer('mg-menu-item', entree.href ? { href: entree.href, status: statut(actif) } : { status: statut(actif) });
    element.append(creer('span', { slot: 'label' }, entree.libelle));
    return element;
  };
  for (const entree of entrees) {
    if (!entree.enfants) {
      menu.append(item(entree, entree.page === pageActive));
      continue;
    }
    // Parent sans lien : il est actif quand l'une de ses pages est ouverte, et déroule un sous-menu vertical.
    const parent = item(entree, entree.enfants.some((enfant) => enfant.page === pageActive));
    const sousMenu = creer('mg-menu', { direction: 'vertical', label: entree.libelle });
    for (const enfant of entree.enfants) sousMenu.append(item(enfant, enfant.page === pageActive));
    parent.append(sousMenu);
    ouvrirAuSurvol(parent);
    menu.append(parent);
  }
  return menu;
}

/** Une promesse qui ne se résout jamais : la page en cours est abandonnée (redirection ou erreur affichée). */
const abandonnerLaPage = () => new Promise(() => {});

/**
 * Garde commune de toutes les pages, à appeler en premier. Enchaîne les redirections :
 * amorçage nécessaire, non connecté, changement de mot de passe imposé, mauvais rôle.
 * Quand la page doit être abandonnée, la promesse ne se résout jamais : le code
 * qui suit l'`await` ne s'exécute pas.
 * @param {'administrateur' | 'professeur' | null} role `null` : tout compte connecté convient
 * @returns {Promise<{ identifiant: string, role: string, professeurId: string | null, nomAffiche: string, doitChangerMotDePasse: boolean }>}
 */
export async function exigerRole(role) {
  let moi;
  try {
    const { necessaire } = await appel('GET', '/api/amorcage');
    if (necessaire) {
      location.replace('amorcage.html');
      return abandonnerLaPage();
    }
    moi = await appel('GET', '/api/moi');
  } catch (erreur) {
    // 401 : api.js redirige déjà vers la connexion.
    if (erreur.statut !== 401) afficherErreur(erreur.message);
    return abandonnerLaPage();
  }

  const surLaPageMotDePasse = location.pathname.endsWith('/mot-de-passe.html');
  if (moi.doitChangerMotDePasse && !surLaPageMotDePasse) {
    location.replace('mot-de-passe.html');
    return abandonnerLaPage();
  }
  if (role !== null && moi.role !== role) {
    afficherErreur('Cette page n’est pas accessible avec votre compte. Retour à l’accueil…');
    setTimeout(() => location.replace('index.html'), DELAI_RETOUR_ACCUEIL_MS);
    return abandonnerLaPage();
  }
  return moi;
}
