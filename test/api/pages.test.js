import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, extname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { creerApplication } from '../aide/application.js';
import { enCentimes as enCentimesDomaine, enEuros as enEurosDomaine } from '../../src/domaine/montants.js';

const DOSSIER_PUBLIC = fileURLToPath(new URL('../../public/', import.meta.url));
const CSS_COMPOSANTS = 'mg-components@6.33.0/dist/mg-components/mg-components.css';
const CSS_STYLES = '@mgdis/styles@2.25.0/dist/styles.css';
const JS_COMPOSANTS = 'mg-components@6.33.0/dist/mg-components/mg-components.esm.js';
const EXTENSIONS_TEXTE = new Set(['.html', '.css', '.js', '.json', '.svg']);

/** Tous les fichiers de `public/`, sous-dossiers compris : la liste n'est jamais figée. */
function listerFichiers(dossier) {
  return readdirSync(dossier).flatMap((nom) => {
    const chemin = join(dossier, nom);
    return statSync(chemin).isDirectory() ? listerFichiers(chemin) : [chemin];
  });
}

const fichiers = listerFichiers(DOSSIER_PUBLIC);
const pages = fichiers.filter((chemin) => extname(chemin) === '.html');
const nomRelatif = (chemin) => relative(DOSSIER_PUBLIC, chemin).split(sep).join('/');

/** Les morceaux de CSS d'un fichier : le fichier entier pour un `.css`, chaque bloc `<style>` d'une page. */
function cssDe(chemin) {
  const source = readFileSync(chemin, 'utf8');
  if (extname(chemin) === '.css') return [source];
  if (extname(chemin) === '.html') return [...source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]);
  return [];
}

const sansCommentaires = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

const COULEURS_NOMMEES = [
  'black', 'white', 'red', 'green', 'blue', 'yellow', 'orange', 'purple', 'pink', 'brown', 'gray', 'grey',
  'cyan', 'magenta', 'lime', 'navy', 'teal', 'maroon', 'olive', 'silver', 'aqua', 'fuchsia', 'gold',
  'indigo', 'violet', 'crimson', 'coral', 'salmon', 'khaki', 'beige', 'ivory', 'tan', 'turquoise',
];
const COULEUR_NOMMEE = new RegExp(`(?<![\\w-])(?:${COULEURS_NOMMEES.join('|')})(?![\\w-])`, 'i');
// Un `#` d'ancre (`href="#cafe"`) n'est pas une couleur.
const COULEUR_HEXA = /(?<!href=["'])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/i;
const COULEUR_FONCTION = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i;
/** La seule couleur hors design system, demandée par la gestionnaire : en-tête et pied des tableaux d'effectifs. */
const DECLARATION_ROSE_ECOLE = 'background-color: pink;';

describe('pages du front', () => {
  let app;
  afterEach(async () => {
    if (app) await app.close();
    app = null;
  });

  it('GET / sert la page d’accueil en HTML français', async () => {
    app = creerApplication(null);
    const reponse = await app.inject({ method: 'GET', url: '/' });
    assert.equal(reponse.statusCode, 200);
    assert.match(reponse.headers['content-type'], /^text\/html/);
    assert.match(reponse.body, /<html lang="fr">/);
  });

  it('chaque page de public/ est servie en 200, text/html, lang="fr"', async () => {
    assert.ok(pages.length >= 4, 'au moins les pages du socle');
    app = creerApplication(null);
    for (const page of pages) {
      const reponse = await app.inject({ method: 'GET', url: `/${nomRelatif(page)}` });
      assert.equal(reponse.statusCode, 200, nomRelatif(page));
      assert.match(reponse.headers['content-type'], /^text\/html/, nomRelatif(page));
      assert.match(reponse.body, /<html lang="fr">/, nomRelatif(page));
    }
  });

  it('sert les écrans d’amorçage, d’administration et de saisie, avec leurs scripts', async () => {
    app = creerApplication(null);
    for (const page of ['amorcage', 'administration', 'saisie']) {
      const reponse = await app.inject({ method: 'GET', url: `/${page}.html` });
      assert.equal(reponse.statusCode, 200, `${page}.html`);
      assert.match(reponse.headers['content-type'], /^text\/html/, `${page}.html`);
      assert.match(reponse.body, new RegExp(`src="js/${page}\\.js"`), `${page}.html charge son script`);
      const script = await app.inject({ method: 'GET', url: `/js/${page}.js` });
      assert.equal(script.statusCode, 200, `${page}.js`);
      assert.match(script.headers['content-type'], /javascript/, `${page}.js`);
    }
  });

  it('l’administration a quatre sections h2 sous son h1 unique ; ni elle ni l’amorçage n’ont de <form> natif', () => {
    const source = readFileSync(join(DOSSIER_PUBLIC, 'administration.html'), 'utf8');
    const titres = [...source.matchAll(/<h2[^>]*>([^<]+)<\/h2>/g)].map((m) => m[1]);
    assert.deepEqual(titres, ['Professeurs et comptes', 'Année et dotations', 'Effectifs par professeur', 'Nouvelle année']);
    for (const page of ['amorcage', 'administration', 'saisie']) {
      assert.doesNotMatch(readFileSync(join(DOSSIER_PUBLIC, `${page}.html`), 'utf8'), /<form[\s>]/i, `${page}.html : mg-form, jamais <form>`);
    }
  });

  it('l’administration replie ses trois premières sections (mg-details ouverts, titre h2 en résumé), pas la nouvelle année', () => {
    const source = readFileSync(join(DOSSIER_PUBLIC, 'administration.html'), 'utf8');
    const repliables = [...source.matchAll(/<mg-details\b([^>]*)>\s*<h2 slot="summary"[^>]*>([^<]+)<\/h2>/g)];
    assert.deepEqual(repliables.map((m) => m[2]), ['Professeurs et comptes', 'Année et dotations', 'Effectifs par professeur']);
    for (const [, attributs, titre] of repliables) {
      assert.match(attributs, /\sexpanded\b/, `${titre} : ouverte à l’arrivée sur la page`);
      assert.match(attributs, /toggle-opened="Masquer[^"]*"/, `${titre} : libellé pour replier`);
      assert.match(attributs, /toggle-closed="Afficher[^"]*"/, `${titre} : libellé pour déplier`);
    }
    assert.doesNotMatch(source, /<mg-details\b[^>]*>\s*<h2 slot="summary"[^>]*>Nouvelle année/);
    // Le choix de l'année pilote deux sections : il reste visible quand on les replie.
    assert.ok(source.indexOf('id="zone-annee"') < source.indexOf('<mg-details'), 'le choix de l’année est au-dessus des sections');
  });

  it('sert les scripts du front en JavaScript', async () => {
    app = creerApplication(null);
    for (const script of ['api.js', 'commun.js']) {
      const reponse = await app.inject({ method: 'GET', url: `/js/${script}` });
      assert.equal(reponse.statusCode, 200, script);
      assert.match(reponse.headers['content-type'], /javascript/, script);
    }
  });

  it('chaque page charge mg-components.css, puis styles.css, puis le module des composants', () => {
    for (const page of pages) {
      const source = readFileSync(page, 'utf8');
      const rang = [CSS_COMPOSANTS, CSS_STYLES, JS_COMPOSANTS].map((fragment) => source.indexOf(fragment));
      assert.ok(rang.every((position) => position >= 0), `${nomRelatif(page)} : les trois ressources MGDIS doivent être chargées`);
      assert.ok(rang[0] < rang[1], `${nomRelatif(page)} : styles.css doit venir après mg-components.css`);
      assert.ok(rang[1] < rang[2], `${nomRelatif(page)} : le module des composants vient en dernier`);
      assert.match(source, /<script type="module" src="https:\/\/cdn\.jsdelivr\.net[^"]*mg-components\.esm\.js"><\/script>/, nomRelatif(page));
    }
  });
});

describe('accessibilité statique des pages (RGAA)', () => {
  it('chaque page a lang="fr", un titre et un seul h1', () => {
    for (const page of pages) {
      const source = readFileSync(page, 'utf8');
      assert.match(source, /<html lang="fr">/, nomRelatif(page));
      assert.match(source, /<title>[^<]+<\/title>/, nomRelatif(page));
      assert.equal(source.match(/<h1[\s>]/gi)?.length ?? 0, 1, `${nomRelatif(page)} : exactement un h1`);
    }
  });

  it('chaque mg-input-* écrit dans une page porte un attribut label non vide', () => {
    for (const page of pages) {
      const source = readFileSync(page, 'utf8');
      for (const [balise] of source.matchAll(/<mg-input[\w-]*\b[^>]*>/gi)) {
        assert.match(balise, /\slabel="[^"]+"/, `${nomRelatif(page)} : champ sans label : ${balise}`);
      }
    }
  });
});

describe('règles du design system sur public/', () => {
  it('aucune couleur en dur (hexadécimale, fonctionnelle ou nommée), aucun thème sombre', () => {
    const texte = fichiers.filter((chemin) => EXTENSIONS_TEXTE.has(extname(chemin)));
    assert.ok(texte.length > 0);
    for (const fichier of texte) {
      // Seule exception, voulue par la gestionnaire : le rose de l'école, déclaré une fois dans commun.css.
      const source = readFileSync(fichier, 'utf8').replace(DECLARATION_ROSE_ECOLE, '');
      assert.doesNotMatch(source, COULEUR_HEXA, `${nomRelatif(fichier)} contient une couleur hexadécimale`);
      assert.doesNotMatch(source, COULEUR_FONCTION, `${nomRelatif(fichier)} contient une couleur fonctionnelle (rgb, hsl…)`);
      assert.doesNotMatch(source, /prefers-color-scheme/, `${nomRelatif(fichier)} : thème clair uniquement`);
    }
  });

  it('aucune couleur nommée dans les valeurs CSS (fichiers .css et blocs <style>)', () => {
    for (const fichier of fichiers) {
      for (const css of cssDe(fichier)) {
        // Seule exception, voulue par la gestionnaire : le rose (pink) des tableaux d'effectifs.
        for (const [, valeur] of sansCommentaires(css).replace(DECLARATION_ROSE_ECOLE, '').matchAll(/:\s*([^;{}]+)/g)) {
          assert.doesNotMatch(valeur, COULEUR_NOMMEE, `${nomRelatif(fichier)} : couleur nommée dans « ${valeur.trim()} »`);
        }
      }
    }
  });

  it('aucun attribut style="…" dans les pages : la mise en page vit dans le CSS', () => {
    for (const page of pages) {
      assert.doesNotMatch(readFileSync(page, 'utf8'), /\sstyle\s*=/i, `${nomRelatif(page)} : attribut style`);
    }
  });

  it('tout le CSS (fichiers .css et blocs <style>) n’emploie que des variables --mg-*, jamais de variable maison', () => {
    for (const fichier of fichiers) {
      for (const css of cssDe(fichier)) {
        const source = sansCommentaires(css);
        for (const [, nom] of source.matchAll(/(--[\w-]+)\s*:/g)) {
          assert.match(nom, /^--mg-/, `${nomRelatif(fichier)} déclare une variable maison : ${nom}`);
        }
        for (const [, nom] of source.matchAll(/var\(\s*(--[\w-]+)/g)) {
          assert.match(nom, /^--mg-b-/, `${nomRelatif(fichier)} utilise une variable hors tokens : ${nom}`);
        }
      }
    }
    assert.ok(fichiers.some((fichier) => extname(fichier) === '.css'), 'au moins une feuille de style');
  });

  it('commun.css emploie bien des tokens --mg-b-* (le contrôle ci-dessus n’est pas vide)', () => {
    const source = readFileSync(join(DOSSIER_PUBLIC, 'commun.css'), 'utf8');
    assert.ok([...source.matchAll(/var\(\s*--mg-b-/g)].length > 0);
  });

  it('les gardes détectent bien ce qu’ils interdisent', () => {
    assert.match('color: #fff;', COULEUR_HEXA);
    assert.match('color: #a1b2c3;', COULEUR_HEXA);
    assert.doesNotMatch('<a href="#cafe">', COULEUR_HEXA);
    assert.match('background: rgba(0,0,0,.5)', COULEUR_FONCTION);
    assert.match(' red', COULEUR_NOMMEE);
    assert.doesNotMatch('var(--mg-b-color-dark)', COULEUR_NOMMEE);
    assert.doesNotMatch('flex-start', COULEUR_NOMMEE);
  });
});

describe('adresses inconnues hors de /api', () => {
  let app;
  afterEach(async () => {
    if (app) await app.close();
    app = null;
  });

  it('une page inconnue rend 404 en HTML français, pas la forme par défaut de Fastify', async () => {
    app = creerApplication(null);
    const reponse = await app.inject({ method: 'GET', url: '/nexiste-pas.html' });
    assert.equal(reponse.statusCode, 404);
    assert.match(reponse.headers['content-type'], /^text\/html/);
    assert.match(reponse.body, /<html lang="fr">/);
    assert.match(reponse.body, /n’existe pas/);
  });

  it('une adresse inconnue sous /api rend toujours { message, details } en JSON', async () => {
    app = creerApplication(null);
    const reponse = await app.inject({ method: 'GET', url: '/api/sante/absente' });
    assert.equal(reponse.statusCode, 503);
    assert.match(reponse.headers['content-type'], /json/);
    assert.ok('message' in reponse.json());
  });
});

describe('montants du front (public/js/commun.js)', async () => {
  const { enCentimes, enEuros } = await import(pathToFileURL(join(DOSSIER_PUBLIC, 'js', 'commun.js')).href);
  const NBSP = ' ';

  it('enCentimes lit les saisies courantes', () => {
    assert.equal(enCentimes('1 234,50'), 123450);
    assert.equal(enCentimes(`1${NBSP}234,50`), 123450, 'espace insécable');
    assert.equal(enCentimes('1 234,50'), 123450, 'espace fine insécable');
    assert.equal(enCentimes('0,5'), 50);
    assert.equal(enCentimes('12'), 1200);
    assert.equal(enCentimes('12.5'), 1250, 'point décimal accepté');
    assert.equal(enCentimes('0,01'), 1);
  });

  it('enCentimes refuse trois décimales, zéro, le négatif et le non-numérique', () => {
    for (const saisie of ['1,234', '0', '0,00', '-5', '-0,50', '', 'abc', '1,2,3', null, undefined]) {
      assert.throws(() => enCentimes(saisie), Error, `saisie refusée : ${String(saisie)}`);
    }
  });

  it('enEuros formate avec espace insécable et virgule décimale', () => {
    assert.equal(enEuros(123450), `1${NBSP}234,50`);
    assert.equal(enEuros(50), '0,50');
    assert.equal(enEuros(0), '0,00');
    assert.equal(enEuros(5), '0,05');
    assert.equal(enEuros(100000000), `1${NBSP}000${NBSP}000,00`);
    assert.equal(enEuros(-123450), `-1${NBSP}234,50`, 'le négatif s’affiche (un solde peut l’être)');
  });

  it('enEuros refuse ce qui n’est pas un entier de centimes', () => {
    for (const valeur of [12.5, NaN, '100', null, undefined]) {
      assert.throws(() => enEuros(valeur), Error, `valeur refusée : ${String(valeur)}`);
    }
  });

  it('le formatage et la saisie sont réciproques, et identiques à ceux du domaine', () => {
    for (const centimes of [1, 99, 100, 101, 123450, 99999999]) {
      assert.equal(enCentimes(enEuros(centimes)), centimes);
      assert.equal(enEuros(centimes), enEurosDomaine(centimes));
    }
    for (const saisie of ['1 234,50', '0,5', '12', '7,05']) {
      assert.equal(enCentimes(saisie), enCentimesDomaine(saisie));
    }
  });
});

describe('décisions des écrans d’amorçage et d’administration (public/js/calculs.js)', async () => {
  const { anneeDu, versCentimes, lireEffectif, ecartEffectifs, libelleTranche2, phraseDesactivation, motifExige, libellesMotif, libelleEnveloppe2 } = await import(pathToFileURL(join(DOSSIER_PUBLIC, 'js', 'calculs.js')).href);

  it('l’année est l’année civile de la date', () => {
    assert.equal(anneeDu(new Date(2026, 0, 1)), '2026');
    assert.equal(anneeDu(new Date(2026, 6, 31)), '2026');
    assert.equal(anneeDu(new Date(2026, 11, 31)), '2026');
  });

  it('versCentimes admet zéro, convertit les montants et rend null pour une saisie vide', () => {
    assert.equal(versCentimes('0'), 0);
    assert.equal(versCentimes('0,00'), 0);
    assert.equal(versCentimes('0.0'), 0);
    assert.equal(versCentimes('1234.50'), 123450);
    assert.equal(versCentimes('1 234,5'), 123450);
    assert.equal(versCentimes(''), null);
    assert.equal(versCentimes(undefined), null);
  });

  it('versCentimes refuse le négatif, le non-numérique et trois décimales', () => {
    for (const saisie of ['-5', 'abc', '1,234']) assert.throws(() => versCentimes(saisie), Error, saisie);
  });

  it('lireEffectif : vide → null, entier positif ou nul, sinon une erreur', () => {
    assert.equal(lireEffectif(''), null);
    assert.equal(lireEffectif('  '), null);
    assert.equal(lireEffectif('0'), 0);
    assert.equal(lireEffectif(' 25 '), 25);
    for (const saisie of ['25.5', '25,5', '-1', 'abc', '1e3']) assert.throws(() => lireEffectif(saisie), /Nombre d’élèves invalide/, saisie);
  });

  it('ecartEffectifs : signale un écart avec l’école, rien si égal ou si l’école est vide', () => {
    assert.equal(ecartEffectifs(138, 140), '138 élèves répartis pour 140 dans l’école');
    assert.equal(ecartEffectifs(140, 140), null);
    assert.equal(ecartEffectifs(12, null), null);
  });

  it('libelleTranche2 : un libellé par état, le montant quand elle est répartie', () => {
    assert.equal(libelleTranche2('en-septembre', 0), 'En septembre');
    assert.equal(libelleTranche2('non-repartie', 0), 'Non répartie');
    assert.equal(libelleTranche2('a-saisir', 0), 'À saisir');
    assert.equal(libelleTranche2('repartie', 22361), '223,61 €');
  });

  it('phraseDesactivation : annonce le repartage de la tranche 2 et du reste, rien sans l’un ni l’autre', () => {
    const n = (texte) => texte?.replace(/\s/g, ' ') ?? null;
    assert.equal(n(phraseDesactivation(22361, 0, 4)), 'Sa tranche 2 de 223,61 € sera repartagée entre les 4 autres professeurs.');
    assert.equal(n(phraseDesactivation(22361, 0, 1)), 'Sa tranche 2 de 223,61 € sera reversée à l’autre professeur.');
    assert.equal(n(phraseDesactivation(0, 15000, 4)), 'Son reste de 150,00 € sera repartagé entre les 4 autres professeurs.');
    assert.equal(n(phraseDesactivation(22361, 15000, 4)), 'Sa tranche 2 de 223,61 € et son reste de 150,00 € seront repartagés entre les 4 autres professeurs.');
    assert.equal(n(phraseDesactivation(22361, 15000, 1)), 'Sa tranche 2 de 223,61 € et son reste de 150,00 € seront reversés à l’autre professeur.');
    assert.equal(n(phraseDesactivation(0, 15000, 0)), 'Son reste de 150,00 € sera ajouté à la tranche 2, partagée en septembre entre les professeurs actifs.');
    assert.equal(phraseDesactivation(0, 0, 4), null);
  });

  it('libelleEnveloppe2 : les 25 %, plus chaque reste reversé avec son auteur', () => {
    const n = (texte) => texte.replace(/\s/g, ' ');
    assert.equal(n(libelleEnveloppe2(140000, [])), '1 400,00 €');
    assert.equal(n(libelleEnveloppe2(140000, [{ prenom: 'Paul', nom: 'Durand', montant: 15000 }])), '1 400,00 € + 150,00 € reversés par Paul Durand pour fermeture de classe');
    assert.equal(
      n(libelleEnveloppe2(140000, [{ prenom: 'Paul', nom: 'Durand', montant: 15000 }, { prenom: 'Anne', nom: 'Roux', montant: 5000 }])),
      '1 400,00 € + 150,00 € reversés par Paul Durand pour fermeture de classe + 50,00 € reversés par Anne Roux pour fermeture de classe',
    );
  });

  it('motifExige : seulement si une valeur déjà saisie change, comme le serveur', () => {
    assert.equal(motifExige({ elevesTranche1: 25 }, { elevesTranche1: 25 }), false, 'rien ne change');
    assert.equal(motifExige({ elevesTranche2: null }, { elevesTranche2: 23 }), false, 'remplir une valeur vide');
    assert.equal(motifExige({ elevesTranche1: 25 }, { elevesTranche1: 27 }), true, 'modifier une valeur saisie');
    assert.equal(motifExige({ elevesTranche1: 25 }, { elevesTranche1: null }), true, 'vider une valeur saisie');
    assert.equal(motifExige({ montantAlloueForce: 750000 }, { montantAlloueForce: null }), true, 'revenir au calcul');
    assert.equal(motifExige({ elevesTranche1: 25 }, {}), false, 'un champ absent de la saisie ne change pas');
  });

  it('libellesMotif : l’obligation se lit sur le libellé et l’aide du champ', () => {
    assert.deepEqual(libellesMotif(true, 'aide'), { label: 'Motif (obligatoire)', aide: 'Une valeur déjà saisie a changé : indiquez pourquoi.' });
    assert.deepEqual(libellesMotif(false, 'aide'), { label: 'Motif', aide: 'aide' });
  });

  it('les écrans affichent l’obligation du motif dès qu’une modification la déclenche', () => {
    for (const fichier of ['administration.js', 'tranche2.js']) {
      const source = readFileSync(join(DOSSIER_PUBLIC, 'js', fichier), 'utf8');
      assert.match(source, /motifExige\(/, fichier);
      assert.match(source, /setAttribute\('required', ''\)/, fichier);
      assert.match(source, /removeAttribute\('required'\)/, fichier);
    }
  });

  it('administration.html : tous les mg-form portent label-on-top, sauf celui de l’année (libellés en ligne)', () => {
    for (const page of ['administration', 'amorcage', 'saisie']) {
      for (const [balise] of readFileSync(join(DOSSIER_PUBLIC, `${page}.html`), 'utf8').matchAll(/<mg-form\b[^>]*>/g)) {
        if (balise.includes('id="formulaire-annee"')) continue;
        assert.match(balise, /\slabel-on-top[\s>]/, `${page}.html : ${balise}`);
      }
    }
  });

  it('administration.html : formulaire de l’année avec libellé et champ sur une ligne, sauf le motif', () => {
    const page = readFileSync(join(DOSSIER_PUBLIC, 'administration.html'), 'utf8');
    const formulaire = page.match(/<mg-form\b[^>]*id="formulaire-annee"[^>]*>[\s\S]*?<\/mg-form>/)[0];
    assert.doesNotMatch(formulaire.match(/<mg-form\b[^>]*>/)[0], /\slabel-on-top[\s>]/, 'le formulaire ne met pas tous les libellés au-dessus');
    assert.match(formulaire.match(/<mg-form\b[^>]*>/)[0], /class="formulaire-en-ligne"/);
    // La colonne des libellés s'élargit par la variable de mg-input, pour qu'aucun libellé ne passe sur deux lignes.
    assert.match(readFileSync(join(DOSSIER_PUBLIC, 'commun.css'), 'utf8'), /\.formulaire-en-ligne > \* \{\s*--mg-c-input-title-width: \d+rem;/);
    for (const [balise] of formulaire.matchAll(/<mg-input-[a-z]+\b[^>]*>/g)) {
      if (balise.includes('identifier="motif-annee"')) assert.match(balise, /\slabel-on-top[\s>]/, 'le motif garde son libellé au-dessus');
      else assert.doesNotMatch(balise, /\slabel-on-top[\s>]/, balise);
    }
  });
});

describe('écran de saisie d’une dépense (public/saisie.html)', () => {
  const source = readFileSync(join(DOSSIER_PUBLIC, 'saisie.html'), 'utf8');

  it('annonce les formats acceptés et la taille maximale avant l’envoi, et le rôle de la date', () => {
    assert.match(source, /pdf, jpg, jpeg, png, docx, xlsx/i);
    assert.match(source, /10 Mo/);
    assert.match(source, /<mg-input-file\b[^>]*\saccept="[^"]*\.pdf[^"]*"/);
    assert.match(source, /n’influe pas sur l’année d’imputation/);
  });

  it('place l’année puis le professeur avant la date, le libellé, le montant et le justificatif', () => {
    const reperes = ['zone-annee', 'zone-professeur', 'encart-solde', 'identifier="date"', 'identifier="libelle"', 'identifier="montant"', 'identifier="justificatif"'];
    const ordre = reperes.map((repere) => source.indexOf(repere));
    assert.ok(ordre.every((position) => position >= 0), 'tous les repères sont présents');
    assert.deepEqual(ordre, [...ordre].sort((a, b) => a - b), 'ordre de la disposition');
  });
});

describe('écran de saisie : garde-fous du script (public/js/saisie.js)', () => {
  const script = readFileSync(join(DOSSIER_PUBLIC, 'js', 'saisie.js'), 'utf8');

  it('le renvoi vers l’administration est un vrai lien, pas un bouton qui navigue', () => {
    assert.ok(script.includes("creer('a', { href: 'administration.html' }"));
    assert.ok(!script.includes('location.assign'));
  });

  it('le solde précédent est effacé avant la requête, et l’aide du montant n’invente pas « TTC »', () => {
    const debut = script.indexOf('async function chargerSolde()');
    const avantRequete = script.slice(debut, script.indexOf("await appel('GET'", debut));
    assert.ok(avantRequete.includes('ligne = undefined;'));
    assert.ok(avantRequete.includes('soldeCharge = false;'));
    assert.doesNotMatch(readFileSync(join(DOSSIER_PUBLIC, 'saisie.html'), 'utf8'), /TTC/);
  });

  it('une initialisation ratée bloque la soumission avec un message, et ne lit jamais .at(-1) sans garde', () => {
    assert.ok(script.includes('if (!initialise)'));
    assert.ok(script.includes('if (anneeInitiale) selecteurAnnee.value'));
  });
});

describe('décisions de l’écran de saisie (public/js/calculs.js)', async () => {
  const { dateDuJour, decrireDotation, depasseLeRestant, sansDotation } = await import(pathToFileURL(join(DOSSIER_PUBLIC, 'js', 'calculs.js')).href);

  it('dateDuJour rend la date locale au format AAAA-MM-JJ', () => {
    assert.equal(dateDuJour(new Date(2026, 8, 4)), '2026-09-04');
    assert.equal(dateDuJour(new Date(2026, 11, 31, 23, 59)), '2026-12-31', 'tard le soir, toujours le jour local');
    assert.equal(dateDuJour(new Date(2026, 0, 1, 0, 5)), '2026-01-01');
  });

  it('decrireDotation précise le reste reversé seulement quand il n’est pas nul', () => {
    const normalise = (texte) => texte.replace(/\s/g, ' ');
    assert.equal(normalise(decrireDotation({ dotation: 150000 })), '1 500,00 €');
    assert.equal(normalise(decrireDotation({ dotation: 150000, reverse: 0 })), '1 500,00 €');
    assert.equal(normalise(decrireDotation({ dotation: 60000, reverse: 15000 })), '600,00 € (750,00 € dont 150,00 € reversés à la tranche 2)');
  });

  it('sansDotation : pas de ligne, ou une dotation nulle', () => {
    assert.equal(sansDotation(undefined), true);
    assert.equal(sansDotation({ dotation: 0 }), true);
    assert.equal(sansDotation({ dotation: 100 }), false);
  });

  it('depasseLeRestant : strictement au-dessus du restant, saisie illisible ou vide sans avertissement', () => {
    assert.equal(depasseLeRestant('100,01', 10000), true);
    assert.equal(depasseLeRestant('100', 10000), false, 'égal au restant : pas de dépassement');
    assert.equal(depasseLeRestant('50', 10000), false);
    assert.equal(depasseLeRestant('10', -500), true, 'restant déjà négatif');
    assert.equal(depasseLeRestant('', 10000), false);
    assert.equal(depasseLeRestant('abc', 10000), false);
    assert.equal(depasseLeRestant(12.5, 1000), true, 'nombre produit par mg-input-numeric');
  });
});

describe('écran de vue d’ensemble (public/vue-ensemble.html)', () => {
  let app;
  afterEach(async () => {
    if (app) await app.close();
    app = null;
  });

  it('GET /vue-ensemble.html est servie avec son script, et le menu y mène déjà', async () => {
    app = creerApplication(null);
    const reponse = await app.inject({ method: 'GET', url: '/vue-ensemble.html' });
    assert.equal(reponse.statusCode, 200);
    assert.match(reponse.headers['content-type'], /^text\/html/);
    assert.match(reponse.body, /src="js\/vue-ensemble\.js"/);
    const script = await app.inject({ method: 'GET', url: '/js/vue-ensemble.js' });
    assert.equal(script.statusCode, 200);
    assert.match(script.headers['content-type'], /javascript/);
  });

  it('pas de <form> natif, mg-form en label-on-top, deux fenêtres modales (modifier, supprimer)', () => {
    const source = readFileSync(join(DOSSIER_PUBLIC, 'vue-ensemble.html'), 'utf8');
    assert.doesNotMatch(source, /<form[\s>]/i);
    for (const [balise] of source.matchAll(/<mg-form\b[^>]*>/g)) assert.match(balise, /\slabel-on-top[\s>]/);
    assert.equal(source.match(/<mg-modal\b/g)?.length, 2);
    assert.match(source, /conservé sur le serveur/, 'la suppression rassure : le justificatif est conservé');
  });
});

describe('tableau des professeurs, partagé par la vue d’ensemble et la saisie (public/js/tableau-professeurs.js)', () => {
  const module = readFileSync(join(DOSSIER_PUBLIC, 'js', 'tableau-professeurs.js'), 'utf8');

  it('les deux écrans dessinent le même tableau, venu du même module', () => {
    for (const fichier of ['vue-ensemble.js', 'saisie.js']) {
      const script = readFileSync(join(DOSSIER_PUBLIC, 'js', fichier), 'utf8');
      assert.match(script, /from '\.\/tableau-professeurs\.js'/, fichier);
      assert.ok(script.includes('lignesProfesseur('), `${fichier} : lignes du tableau partagé`);
      assert.ok(script.includes('TITRES_PROFESSEURS'), `${fichier} : mêmes colonnes`);
      assert.doesNotMatch(script, /function (construireTable|detailDepenses|celluleRestant)\b/, `${fichier} : pas de copie locale`);
    }
  });

  it('le justificatif est un vrai lien vers l’API, jamais un bouton qui navigue', () => {
    assert.ok(module.includes('const adresse = `/api/depenses/${depense._id}/document`;'));
    assert.ok(module.includes("creer('a', { href: adresse }"), 'le lien de téléchargement, à côté du bouton Voir');
    assert.ok(!module.includes('location.assign'));
    assert.match(module, /aucun justificatif/);
  });

  it('la colonne Actions n’existe que si l’écran fournit des actions', () => {
    assert.match(module, /actions \? \[\.\.\.COLONNES_DEPENSES, 'Actions'\] : COLONNES_DEPENSES/);
  });
});

describe('écran de saisie : dépenses du professeur choisi (public/saisie.html, public/js/saisie.js)', () => {
  const page = readFileSync(join(DOSSIER_PUBLIC, 'saisie.html'), 'utf8');
  const script = readFileSync(join(DOSSIER_PUBLIC, 'js', 'saisie.js'), 'utf8');

  it('le tableau du professeur suit le formulaire, sans être relu en entier par les lecteurs d’écran (l’encart du solde annonce déjà le changement)', () => {
    assert.match(page, /<div id="depenses-professeur"><\/div>/);
    assert.ok(page.indexOf('id="depenses-professeur"') > page.indexOf('</mg-form>'), 'après le formulaire');
  });

  it('seul le professeur choisi est montré, sans les actions de la vue d’ensemble, déplié tant qu’on ne le masque pas', () => {
    assert.ok(script.includes('lignesProfesseur(ligne, {'), 'une seule ligne : celle du professeur choisi');
    assert.doesNotMatch(script, /lignes\.flatMap\(lignesProfesseur\)/, 'jamais tous les professeurs');
    const appelTableau = script.slice(script.indexOf('lignesProfesseur(ligne, {'));
    assert.doesNotMatch(appelTableau.slice(0, appelTableau.indexOf('})')), /actions/, 'pas de Modifier / Supprimer ici');
    assert.ok(script.includes('estDeplie: (id) => !masques.has(id)'), 'ouvert par défaut');
  });

  it('le tableau est effacé avec le solde avant la requête (jamais celui d’un autre professeur)', () => {
    const debut = script.indexOf('async function chargerSolde()');
    const avantRequete = script.slice(debut, script.indexOf("await appel('GET'", debut));
    assert.ok(avantRequete.includes('dessinerDepenses();'));
  });
});

describe('écran de vue d’ensemble : garde-fous du script (public/js/vue-ensemble.js)', () => {
  const script = readFileSync(join(DOSSIER_PUBLIC, 'js', 'vue-ensemble.js'), 'utf8');
  const module = readFileSync(join(DOSSIER_PUBLIC, 'js', 'tableau-professeurs.js'), 'utf8');

  it('ne navigue jamais par script', () => {
    assert.ok(!script.includes('location.assign'));
  });

  it('chaque bouton d’une dépense porte son libellé dans son nom accessible', () => {
    assert.ok(script.includes("creer('span', { class: 'mg-u-visually-hidden' }"));
  });

  it('toute écriture est suivie d’un rechargement de la synthèse, sans calcul de total côté client', () => {
    assert.match(script, /api\/synthese\?annee=/);
    assert.ok((script.match(/await terminerEcriture\(/g) ?? []).length >= 2, 'modification et suppression passent toutes deux par terminerEcriture');
    const debut = script.indexOf('async function terminerEcriture');
    assert.ok(script.slice(debut, script.indexOf('// ----', debut)).includes('await charger()'), 'terminerEcriture relit la synthèse');
    assert.doesNotMatch(script, /\.reduce\(/, 'aucun total recalculé côté client');
  });

  it('le restant négatif passe par un part (la table est dans le shadow DOM de mg-table), avec le token d’alerte', () => {
    assert.ok(module.includes("part: 'restant-negatif'"));
    assert.match(readFileSync(join(DOSSIER_PUBLIC, 'commun.css'), 'utf8'), /mg-table::part\(restant-negatif\)\s*\{[^}]*var\(--mg-b-color-danger\)/);
  });

  // mg-table réécrit le part des lignes (row row-odd / row-even) : chaque professeur occupe deux lignes, la sienne est l'impaire.
  it('la ligne de chaque professeur a un fond rose (token rouge clair du design system), via le part row-odd du seul tableau des professeurs', () => {
    assert.ok(module.includes("creer('mg-table', { 'full-width': '', class: 'tableau-professeurs' })"));
    assert.match(readFileSync(join(DOSSIER_PUBLIC, 'commun.css'), 'utf8'), /mg-table\.tableau-professeurs::part\(row-odd\)\s*\{[^}]*background:\s*var\(--mg-b-color-red-20\)/);
  });

  it('chaque mg-details porte ses deux titres obligatoires, et le sélecteur d’année ignore les valeurs nulles', () => {
    assert.ok(module.includes("'toggle-opened'") && module.includes("'toggle-closed'"));
    assert.ok(script.includes('if (evenement.detail) recharger();'));
  });

  it('l’état affiché est vidé avant la requête (jamais de synthèse périmée)', () => {
    const debut = script.indexOf('async function charger()');
    const avantRequete = script.slice(debut, script.indexOf("await appel('GET'", debut));
    assert.ok(avantRequete.includes('synthese = null;'));
    assert.ok(avantRequete.includes('++numeroChargement'));
  });
});

describe('décisions de l’écran de vue d’ensemble (public/js/calculs.js)', async () => {
  const { champsModifies, horsAnneeCourante } = await import(pathToFileURL(join(DOSSIER_PUBLIC, 'js', 'calculs.js')).href);
  const depense = { professeurId: 'p1', annee: '2026', date: '2026-09-04', libelle: 'Ramette', montant: 1250 };

  it('horsAnneeCourante : vrai dès que l’année affichée n’est pas la courante, faux si on ne connaît pas la courante', () => {
    assert.equal(horsAnneeCourante('2025', '2026'), true);
    assert.equal(horsAnneeCourante('2026', '2026'), false);
    assert.equal(horsAnneeCourante('2025', null), false);
    assert.equal(horsAnneeCourante('2025', undefined), false);
  });

  it('champsModifies : rien si rien ne change, et un montant écrit autrement n’est pas un changement', () => {
    const inchange = { ...depense, montant: '12,50' };
    assert.deepEqual(champsModifies(depense, inchange), {});
    assert.deepEqual(champsModifies(depense, { ...depense, montant: '12.5', libelle: '  Ramette  ' }), {});
  });

  it('champsModifies : ne rend que les champs réellement modifiés, le montant en centimes', () => {
    assert.deepEqual(champsModifies(depense, { ...depense, montant: '15' }), { montant: 1500 });
    assert.deepEqual(champsModifies(depense, { ...depense, montant: '12,50', annee: '2025' }), { annee: '2025' });
    assert.deepEqual(
      champsModifies(depense, { professeurId: 'p2', annee: '2026', date: '2026-10-01', libelle: 'Cahiers', montant: '12,50' }),
      { professeurId: 'p2', date: '2026-10-01', libelle: 'Cahiers' },
    );
  });

  it('champsModifies refuse un montant vide ou illisible plutôt que de l’ignorer', () => {
    assert.throws(() => champsModifies(depense, { ...depense, montant: '' }), /montant/i);
    assert.throws(() => champsModifies(depense, { ...depense, montant: 'abc' }), Error);
  });
});

describe('désignation d’une dépense pour les lecteurs d’écran (public/js/calculs.js)', async () => {
  const { designerDepense } = await import(pathToFileURL(join(DOSSIER_PUBLIC, 'js', 'calculs.js')).href);

  it('deux dépenses en doublon (même libellé, date, montant) reçoivent des noms différents', () => {
    const doublon = { libelle: 'Ramette', date: '2026-09-04', montant: 1250 };
    const noms = [1, 2].map((rang) => designerDepense(doublon, 'Anne Durand', rang, 2));
    assert.notEqual(noms[0], noms[1]);
  });

  it('le nom porte libellé, date, montant et professeur', () => {
    const nom = designerDepense({ libelle: 'Ramette', date: '2026-09-04', montant: 1250 }, 'Anne Durand', 1, 3);
    for (const morceau of ['Ramette', '2026-09-04', '12,50', 'Anne Durand']) assert.ok(nom.includes(morceau), morceau);
  });

  it('le script emploie designerDepense et vide la cible avant chaque requête d’écriture', () => {
    const script = readFileSync(join(DOSSIER_PUBLIC, 'js', 'vue-ensemble.js'), 'utf8');
    assert.ok(script.includes('designerDepense(depense'));
    for (const requete of ["await envoyerFormulaire('PUT'", "await appel('DELETE'"]) {
      const position = script.indexOf(requete);
      assert.ok(script.slice(0, position).lastIndexOf('cible = null;') > script.slice(0, position).lastIndexOf('cible = {'), `${requete} : cible vidée avant`);
    }
  });
});

describe('écran de vue d’ensemble : restauration de la cible (public/js/vue-ensemble.js)', () => {
  it('la cible n’est restaurée après un échec que si la place est libre, aux deux endroits', () => {
    const script = readFileSync(join(DOSSIER_PUBLIC, 'js', 'vue-ensemble.js'), 'utf8');
    const restaurations = [...script.matchAll(/^\s*(.*)cible = prise;/gm)];
    assert.equal(restaurations.length, 2, 'modification et suppression');
    for (const [, avant] of restaurations) assert.equal(avant.trim(), 'if (!cible)', 'restauration conditionnelle');
  });
});

describe('écran de clôture d’année (public/cloture.html)', () => {
  let app;
  afterEach(async () => {
    if (app) await app.close();
    app = null;
  });

  it('GET /cloture.html est servie avec son script, et le menu y mène déjà', async () => {
    app = creerApplication(null);
    const reponse = await app.inject({ method: 'GET', url: '/cloture.html' });
    assert.equal(reponse.statusCode, 200);
    assert.match(reponse.headers['content-type'], /^text\/html/);
    assert.match(reponse.body, /src="js\/cloture\.js"/);
    const script = await app.inject({ method: 'GET', url: '/js/cloture.js' });
    assert.equal(script.statusCode, 200);
    assert.match(script.headers['content-type'], /javascript/);
    assert.match(readFileSync(join(DOSSIER_PUBLIC, 'js', 'commun.js'), 'utf8'), /href: 'cloture\.html'/);
  });

  it('pas de <form> natif, une seule fenêtre : la confirmation, qui prévient que c’est irréversible', () => {
    const source = readFileSync(join(DOSSIER_PUBLIC, 'cloture.html'), 'utf8');
    assert.doesNotMatch(source, /<form[\s>]/i);
    assert.equal(source.match(/<mg-modal\b/g)?.length, 1);
    assert.match(source, /ne peut pas être annulée/);
  });
});

describe('écran de clôture : garde-fous du script (public/js/cloture.js)', () => {
  const script = readFileSync(join(DOSSIER_PUBLIC, 'js', 'cloture.js'), 'utf8');

  it('chaque contrôle d’une ligne porte le nom du professeur dans son nom accessible', () => {
    assert.match(script, /label: `[^`]*\$\{nom}/, 'le champ d’effectif');
    assert.doesNotMatch(script, /mg-input-checkbox/, 'plus de case de report');
  });

  it('la route de clôture est appelée une seule fois, après vidage de la cible (pas de double soumission)', () => {
    assert.equal(script.match(/appel\('POST', '\/api\/annees\/cloture'/g)?.length, 1);
    const debut = script.indexOf('async function cloturer');
    const avantRequete = script.slice(debut, script.indexOf("await appel('POST'", debut));
    assert.ok(avantRequete.includes('envoiEnCours = true'));
  });

  it('la saisie est lue sur les contrôles (pas dans les événements, nuls à l’initialisation), sans aucun report', () => {
    assert.match(script, /function lireSaisies/);
    assert.doesNotMatch(script, /evenement.detail/);
    assert.doesNotMatch(script, /reportActif/);
  });

  it('l’aperçu du partage est demandé à l’API, jamais recalculé ici', () => {
    assert.match(script, /'\/api\/annees\/apercu'/);
  });

  it('un 409 a son propre message', () => {
    assert.match(script, /statut === 409/);
    assert.match(script, /professeurIds/);
  });
});

describe('décisions de l’écran de création d’année (public/js/calculs.js)', async () => {
  const { construireChoix, nommerProfesseurs } = await import(pathToFileURL(join(DOSSIER_PUBLIC, 'js', 'calculs.js')).href);
  const lignes = [
    { professeurId: 'a', nom: 'Martin', prenom: 'Claire', elevesTranche1Propose: 25 },
    { professeurId: 'b', nom: 'Durand', prenom: 'Paul', elevesTranche1Propose: null },
  ];

  it('construireChoix : une entrée par ligne, effectifs entiers ou vides, rien d’autre', () => {
    const choix = construireChoix(lignes, { a: { eleves: '25' }, b: { eleves: '' } });
    assert.deepEqual(choix, [
      { professeurId: 'a', elevesTranche1: 25 },
      { professeurId: 'b', elevesTranche1: null },
    ]);
  });

  it('construireChoix : refuse un effectif illisible en nommant le professeur', () => {
    assert.throws(() => construireChoix(lignes, { a: { eleves: '2,5' }, b: { eleves: '1' } }), /Claire Martin/);
  });

  it('nommerProfesseurs : remplace les identifiants par des noms, garde un repli pour un inconnu', () => {
    assert.deepEqual(nommerProfesseurs(['b', 'zz'], lignes), ['Paul Durand', 'un professeur inconnu']);
  });
});

describe('écran de la tranche 2 (public/tranche2.html)', () => {
  const source = readFileSync(join(DOSSIER_PUBLIC, 'tranche2.html'), 'utf8');
  const script = readFileSync(join(DOSSIER_PUBLIC, 'js', 'tranche2.js'), 'utf8');
  let app;
  afterEach(async () => {
    if (app) await app.close();
    app = null;
  });

  it('GET /tranche2.html est servie avec son script', async () => {
    app = creerApplication(null);
    const reponse = await app.inject({ method: 'GET', url: '/tranche2.html' });
    assert.equal(reponse.statusCode, 200);
    assert.match(reponse.body, /src="js\/tranche2\.js"/);
    assert.equal((await app.inject({ method: 'GET', url: '/js/tranche2.js' })).statusCode, 200);
  });

  it('pas de <form> natif ; l’aperçu passe par l’API, la validation est envoyée une seule fois', () => {
    assert.doesNotMatch(source, /<form[\s>]/i);
    assert.match(script, /'\/api\/annees\/apercu'/);
    assert.equal(script.match(/appel\('PUT', `\/api\/annees\/\$\{[^}]+}\/tranche2`/g)?.length, 1);
    assert.match(script, /envoiEnCours = true/);
  });

  it('préremplit l’effectif de septembre avec celui de janvier, et nomme le professeur dans chaque champ', () => {
    assert.match(script, /elevesTranche2 \?\? ligne\.elevesTranche1/);
    assert.match(script, /label: `[^`]*\$\{nom}/);
  });
});

describe('écran « Mon espace » du professeur (public/mon-espace.html)', () => {
  const source = readFileSync(join(DOSSIER_PUBLIC, 'mon-espace.html'), 'utf8');
  const script = readFileSync(join(DOSSIER_PUBLIC, 'js', 'mon-espace.js'), 'utf8');
  let app;
  afterEach(async () => {
    if (app) await app.close();
    app = null;
  });

  it('GET /mon-espace.html est servie avec son script', async () => {
    app = creerApplication(null);
    const reponse = await app.inject({ method: 'GET', url: '/mon-espace.html' });
    assert.equal(reponse.statusCode, 200);
    assert.match(reponse.headers['content-type'], /^text\/html/);
    assert.match(reponse.body, /src="js\/mon-espace\.js"/);
    const js = await app.inject({ method: 'GET', url: '/js/mon-espace.js' });
    assert.equal(js.statusCode, 200);
    assert.match(js.headers['content-type'], /javascript/);
  });

  it('lecture seule : aucun formulaire ni champ, aucune écriture ; seul l’aperçu des justificatifs (apercu.js) ouvre une fenêtre', () => {
    assert.doesNotMatch(source, /<mg-(?:button|modal|form|input)/i);
    assert.doesNotMatch(source, /<(?:button|form|input|select|textarea)[\s>]/i);
    assert.doesNotMatch(script, /mg-button|mg-modal|mg-form|'POST'|'PUT'|'PATCH'|'DELETE'/);
    // L'aperçu est le seul bouton et la seule fenêtre de « Mon espace » : il ne fait que regarder.
    const apercu = readFileSync(join(DOSSIER_PUBLIC, 'js', 'apercu.js'), 'utf8');
    assert.doesNotMatch(apercu, /mg-form|mg-input|'POST'|'PUT'|'PATCH'|'DELETE'|appel\(/);
  });

  it('dit à qui s’adresser en cas d’erreur', () => {
    assert.match(source, /Une erreur \? Signalez-la au gestionnaire : lui seul peut corriger une dépense\./);
  });

  it('le script n’appelle que les deux routes de l’espace professeur, aucune route d’administration', () => {
    const interdites = ['/api/synthese', '/api/professeurs', '/api/dotations', '/api/depenses', '/api/annees', '/api/cloture'];
    for (const route of interdites) assert.ok(!script.includes(route), `mon-espace.js ne doit pas contenir ${route}`);
    assert.ok(script.includes('/api/mon-espace'));
    // Un aiguillage reconnaît le piège : `/api/mon-espace/depenses` ne doit pas être pris pour `/api/depenses`.
    assert.ok(!script.replaceAll('/api/mon-espace', '').includes('/api/'), 'toute autre route /api/ est interdite (hors garde commune)');
  });

  it('le téléchargement est un vrai lien, jamais une navigation scriptée', () => {
    assert.ok(script.includes("creer('a', { href:") || script.includes('lienDocument'));
    assert.ok(!script.includes('location.assign'));
    assert.ok(!script.includes('location.href'));
  });

  it('le solde précédent est effacé avant la requête du changement d’année', () => {
    const debut = script.indexOf('async function charger(');
    assert.ok(debut >= 0);
    const avantRequete = script.slice(debut, script.indexOf("await appel('GET'", debut));
    assert.ok(avantRequete.includes('espace = null;'));
    assert.ok(avantRequete.includes('++numeroChargement'));
    assert.ok(script.includes('if (rang !== numeroChargement) return;'));
  });

  it('le menu d’un professeur ne propose que son espace (le mot de passe est sous son nom)', async () => {
    // afficherNavigation écrit dans le DOM : on lit la table des entrées dans le source.
    const commun = readFileSync(join(DOSSIER_PUBLIC, 'js', 'commun.js'), 'utf8');
    const bloc = commun.slice(commun.indexOf('const ENTREES_PROFESSEUR'), commun.indexOf('];', commun.indexOf('const ENTREES_PROFESSEUR')));
    assert.deepEqual([...bloc.matchAll(/href: '([^']+)'/g)].map((m) => m[1]), ['mon-espace.html']);
  });
});

describe('décisions de l’écran « Mon espace » (public/js/calculs.js)', async () => {
  const { salutation, lienDocument, anneesProposees, restantEnAlerte } = await import(pathToFileURL(join(DOSSIER_PUBLIC, 'js', 'calculs.js')).href);

  it('salutation nomme le professeur : prénom puis nom', () => {
    assert.equal(salutation({ prenom: 'Claire', nom: 'Martin' }), 'Bonjour Claire Martin');
  });

  it('lienDocument vise la route de l’espace professeur, identifiant encodé', () => {
    assert.equal(lienDocument('abc123'), '/api/mon-espace/depenses/abc123/document');
    assert.equal(lienDocument('a/b'), '/api/mon-espace/depenses/a%2Fb/document');
  });

  it('anneesProposees : rien sans année ; sinon les années du professeur, plus celle affichée si elle manque, triées', () => {
    assert.deepEqual(anneesProposees([], '2026'), [], 'professeur sans dotation ni dépense : pas de sélecteur');
    assert.deepEqual(anneesProposees(['2025', '2026'], '2026'), ['2025', '2026']);
    assert.deepEqual(anneesProposees(['2025'], '2026'), ['2025', '2026'], 'l’année courante, vide, reste sélectionnable');
    assert.deepEqual(anneesProposees(['2026', '2024'], '2026'), ['2024', '2026']);
    assert.deepEqual(anneesProposees(['2025'], null), ['2025']);
  });

  it('restantEnAlerte : seulement un restant strictement négatif', () => {
    assert.equal(restantEnAlerte(-1), true);
    assert.equal(restantEnAlerte(0), false);
    assert.equal(restantEnAlerte(500), false);
  });
});

describe('saisie d’un montant existant (public/js/calculs.js)', async () => {
  const { saisieEnEuros } = await import(pathToFileURL(join(DOSSIER_PUBLIC, 'js', 'calculs.js')).href);

  it('saisieEnEuros écrit des centimes entiers en euros, sans espace ni flottant', () => {
    assert.equal(saisieEnEuros(0), '0.00');
    assert.equal(saisieEnEuros(5), '0.05');
    assert.equal(saisieEnEuros(123456789), '1234567.89');
    assert.equal(saisieEnEuros(1250), '12.50');
  });
});

describe('aucun report : chaque année est indépendante', () => {
  it('aucun écran ne parle de report ni ne l’envoie', () => {
    for (const fichier of ['administration.html', 'cloture.html', 'js/administration.js', 'js/cloture.js', 'js/vue-ensemble.js', 'js/calculs.js', 'js/mon-espace.js', 'js/saisie.js']) {
      assert.doesNotMatch(readFileSync(join(DOSSIER_PUBLIC, fichier), 'utf8'), /report/i, fichier);
    }
  });
});

describe('écran « École » (dépenses de fonctionnement de l’école)', () => {
  let app;
  afterEach(async () => {
    if (app) await app.close();
    app = null;
  });

  it('should servir administratif.html avec son script', async () => {
    app = creerApplication(null);
    const reponse = await app.inject({ method: 'GET', url: '/administratif.html' });
    assert.equal(reponse.statusCode, 200);
    assert.match(reponse.headers['content-type'], /^text\/html/);
    assert.match(reponse.body, /src="js\/administratif\.js"/);
    const script = await app.inject({ method: 'GET', url: '/js/administratif.js' });
    assert.equal(script.statusCode, 200);
  });

  it('should proposer École dans le menu du gestionnaire et pas dans celui d’un professeur', () => {
    const commun = readFileSync(join(DOSSIER_PUBLIC, 'js', 'commun.js'), 'utf8');
    const bloc = (nom) => commun.slice(commun.indexOf(`const ${nom}`), commun.indexOf('];', commun.indexOf(`const ${nom}`)));
    assert.match(bloc('ENTREES_ADMINISTRATEUR'), /href: 'administratif\.html', libelle: 'École'/);
    assert.doesNotMatch(bloc('ENTREES_PROFESSEUR'), /administratif/);
  });

  it('should lier une carte de l’accueil vers administratif.html', () => {
    assert.match(readFileSync(join(DOSSIER_PUBLIC, 'index.html'), 'utf8'), /<a class="lien-acces" href="administratif\.html">/);
  });

  it('should s’intituler « École » partout où l’usager le lit, sans plus aucun « administratif » visible', () => {
    const page = readFileSync(join(DOSSIER_PUBLIC, 'administratif.html'), 'utf8');
    assert.match(page, /<title>École – /);
    assert.match(page, /<h1>École<\/h1>/);
    assert.match(readFileSync(join(DOSSIER_PUBLIC, 'index.html'), 'utf8'), /<h2>École<\/h2>[\s\S]*?href="administratif\.html">École<\/a>/);
    // Restent les noms techniques : fichiers, routes, clés de page et champs (administratif.html, /api/administratif, repartition.administratif, taux.tauxAdministratif).
    const visible = (texte) => texte.replace(/administratif\.(html|js)|\/api\/administratif|\.administratif\b|'administratif'|\btauxAdministratif\b/g, '');
    for (const fichier of ['administratif.html', 'index.html', 'administration.html', 'js/administratif.js', 'js/budget-a-part.js', 'js/extra-scolaire.js', 'extra-scolaire.html', 'js/administration.js', 'js/cloture.js', 'js/vue-ensemble.js', 'js/commun.js']) {
      assert.doesNotMatch(visible(readFileSync(join(DOSSIER_PUBLIC, fichier), 'utf8')), /administrati(f|ve)/i, fichier);
    }
  });

  it('should n’appeler que l’adresse de son budget et /api/annees, jamais l’argent des professeurs', () => {
    const script = readFileSync(join(DOSSIER_PUBLIC, 'js', 'budget-a-part.js'), 'utf8');
    const appels = [...script.matchAll(/['`](\/api\/[a-z-]+|\/api\/\$\{prefixe\})/g)].map((m) => m[1]);
    assert.ok(appels.length > 0);
    for (const chemin of appels) assert.ok(['/api/${prefixe}', '/api/annees'].includes(chemin), chemin);
    assert.doesNotMatch(script, /\/api\/(depenses|synthese|professeurs|dotations|administratif|extra-scolaire)/);
  });

  it('should démarrer la page commune avec les réglages de l’école', () => {
    const script = readFileSync(join(DOSSIER_PUBLIC, 'js', 'administratif.js'), 'utf8');
    assert.match(script, /from '\.\/budget-a-part\.js'/);
    assert.match(script, /demarrerBudgetAPart\(\{\s*page: 'administratif',\s*prefixe: 'administratif',/);
    assert.match(script, /budget: 'budget de l’école'/);
  });
});

describe('écran « Extra-scolaire » (budget à part : élèves × extra-scolaire par élève)', () => {
  let app;
  afterEach(async () => {
    if (app) await app.close();
    app = null;
  });
  const page = readFileSync(join(DOSSIER_PUBLIC, 'extra-scolaire.html'), 'utf8');

  it('should servir extra-scolaire.html avec son script', async () => {
    app = creerApplication(null);
    const reponse = await app.inject({ method: 'GET', url: '/extra-scolaire.html' });
    assert.equal(reponse.statusCode, 200);
    assert.match(reponse.body, /src="js\/extra-scolaire\.js"/);
    assert.equal((await app.inject({ method: 'GET', url: '/js/extra-scolaire.js' })).statusCode, 200);
  });

  it('should s’intituler « Extra-scolaire » et annoncer son calcul, à part des professeurs et de l’école', () => {
    assert.match(page, /<title>Extra-scolaire – /);
    assert.match(page, /<h1>Extra-scolaire<\/h1>/);
    assert.match(page, /× extra-scolaire par élève/);
    assert.match(page, /budget à part/);
  });

  it('should reprendre la page de l’école : mêmes zones, mêmes champs, mêmes fenêtres', () => {
    const ecole = readFileSync(join(DOSSIER_PUBLIC, 'administratif.html'), 'utf8');
    const reperes = (source) => [...source.matchAll(/\s(?:id|identifier)="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(reperes(page), reperes(ecole));
  });

  it('should démarrer la page commune avec les réglages de l’extra-scolaire', () => {
    const script = readFileSync(join(DOSSIER_PUBLIC, 'js', 'extra-scolaire.js'), 'utf8');
    assert.match(script, /demarrerBudgetAPart\(\{\s*page: 'extra-scolaire',\s*prefixe: 'extra-scolaire',/);
    assert.match(script, /budget: 'budget extra-scolaire'/);
  });

  it('should avoir sa carte sur l’accueil', () => {
    assert.match(readFileSync(join(DOSSIER_PUBLIC, 'index.html'), 'utf8'), /<h2>Extra-scolaire<\/h2>[\s\S]*?<a class="lien-acces" href="extra-scolaire\.html">Extra-scolaire<\/a>/);
  });
});

describe('récapitulatifs du calcul de l’année (administration, création d’année)', () => {
  // Les deux écrans partagent lignesRecapitulatif (calculs.js) : les libellés s'y vérifient une fois.
  it('lignesRecapitulatif : « Budget École » puis « Budget Extra-scolaire », valeur venue de l’API', () => {
    const script = readFileSync(join(DOSSIER_PUBLIC, 'js', 'calculs.js'), 'utf8');
    const ecole = script.indexOf("['Budget École', ");
    const extra = script.indexOf("['Budget Extra-scolaire', ");
    assert.ok(ecole > 0 && extra > ecole, 'les deux lignes, dans cet ordre');
    assert.ok(script.slice(extra, script.indexOf('\n', extra)).includes('extraScolaire'), 'valeur venue de l’API');
    assert.doesNotMatch(script, /\['École'/);
  });
});

describe('menu du gestionnaire : liens parents et enfants', () => {
  it('should regrouper les pages sous « Professeurs » et « Administration de l’année »', async () => {
    const { ENTREES_ADMINISTRATEUR } = await import(pathToFileURL(join(DOSSIER_PUBLIC, 'js', 'commun.js')).href);
    const plan = ENTREES_ADMINISTRATEUR.map((e) => (e.enfants ? [e.libelle, e.enfants.map((x) => [x.libelle, x.href])] : [e.libelle, e.href]));
    assert.deepEqual(plan, [
      ['Accueil', 'index.html'],
      ['Professeurs', [['Saisir une dépense', 'saisie.html'], ['Vue d’ensemble', 'vue-ensemble.html']]],
      ['École', 'administratif.html'],
      ['Extra-scolaire', 'extra-scolaire.html'],
      ['Administration de l’année', [
        ['Paramétrer les professeurs et l’année en cours', 'administration.html'],
        ['Tranche 2 de l’année en cours', 'tranche2.html'],
        ['Création de la nouvelle année', 'cloture.html'],
      ]],
    ]);
    for (const parent of ENTREES_ADMINISTRATEUR.filter((e) => e.enfants)) assert.equal(parent.href, undefined, `${parent.libelle} n’est pas un lien`);
  });

  it('should mettre « Mot de passe » en enfant du nom de l’usager connecté, dans l’en-tête, pour tous les rôles', async () => {
    const { ENTREES_USAGER } = await import(pathToFileURL(join(DOSSIER_PUBLIC, 'js', 'commun.js')).href);
    assert.deepEqual(ENTREES_USAGER.map((e) => [e.libelle, e.href]), [['Mot de passe', 'mot-de-passe.html']]);
    const commun = readFileSync(join(DOSSIER_PUBLIC, 'js', 'commun.js'), 'utf8');
    const navigation = commun.slice(commun.indexOf('export function afficherNavigation'));
    assert.match(navigation, /libelle: moi\.nomAffiche, enfants: ENTREES_USAGER/, 'le nom de l’usager est le parent');
    assert.match(navigation, /identite\.replaceChildren\(menuUsager, deconnexion\)/,'le menu de l’usager remplace le simple nom, à côté de la déconnexion');
  });

  it('should marquer actif le parent de la page ouverte et construire un sous-menu vertical', () => {
    const commun = readFileSync(join(DOSSIER_PUBLIC, 'js', 'commun.js'), 'utf8');
    assert.match(commun, /direction: 'vertical'/);
    assert.match(commun, /enfants\.some\(/);
  });

  it('should ouvrir un sous-menu au survol et le refermer après un court délai à la sortie', () => {
    const commun = readFileSync(join(DOSSIER_PUBLIC, 'js', 'commun.js'), 'utf8');
    assert.match(commun, /addEventListener\('mouseenter'/);
    assert.match(commun, /addEventListener\('mouseleave'/);
    assert.match(commun, /DELAI_FERMETURE_SOUS_MENU_MS = \d+/);
    assert.match(commun, /\.expanded = true/);
  });
});

describe('textes relus après le renommage du menu', () => {
  const lire = (...chemin) => readFileSync(join(DOSSIER_PUBLIC, ...chemin), 'utf8');

  it('aucune phrase « avant de Professeur - Saisir une dépense » : on écrit « avant de saisir une dépense »', () => {
    for (const fichier of ['budget-a-part.js', 'saisie.js']) {
      assert.doesNotMatch(lire('js', fichier), /avant de Professeur/, fichier);
    }
  });

  it('le récapitulatif de l’administration nomme le « Budget Professeurs »', () => {
    assert.ok(lire('js', 'calculs.js').includes("['Budget Professeurs (à partager en 2 tranches)'"));
    assert.doesNotMatch(lire('js', 'calculs.js'), /entre professeur en/);
  });

  it('la page Extra-scolaire donne un exemple de libellé extra-scolaire, pas celui de l’école', () => {
    const page = lire('extra-scolaire.html');
    assert.ok(page.includes('help-text="Par exemple : Île aux Pies : transport par car avec la compagnie …"'));
    assert.doesNotMatch(page, /ramettes/);
  });

  it('la page de saisie s’appelle « Saisir une dépense » ; seule la carte de l’accueil dit « Professeur - Saisir une dépense »', () => {
    const saisie = lire('saisie.html');
    assert.match(saisie, /<h1>Saisir une dépense<\/h1>/);
    assert.match(saisie, /<title>Saisir une dépense – /);
    assert.doesNotMatch(saisie, /Professeur - Saisir/);
    const accueil = lire('index.html');
    assert.match(accueil, /<h2>Professeur - Saisir une dépense<\/h2>/);
    assert.match(accueil, /href="saisie.html">Professeur - Saisir une dépense<\/a>/);
  });
});

describe('taux par élève : saisis et affichés, jamais écrits en dur', async () => {
  const { CHAMPS_TAUX, lireTaux } = await import(pathToFileURL(join(DOSSIER_PUBLIC, 'js', 'calculs.js')).href);
  const lire = (...chemin) => readFileSync(join(DOSSIER_PUBLIC, ...chemin), 'utf8');

  it('lireTaux lit les trois taux en centimes, et refuse un champ vide ou illisible', () => {
    const saisies = { 'taux-par-eleve': '60', 'taux-ecole': '15.5', 'taux-extra-scolaire': '0' };
    assert.deepEqual(lireTaux((identifiant) => saisies[identifiant]), { tauxParEleve: 6000, tauxAdministratif: 1550, tauxExtraScolaire: 0 });
    assert.throws(() => lireTaux((identifiant) => ({ ...saisies, 'taux-ecole': '' })[identifiant]), /Saisissez la part de l’école par élève/);
    assert.throws(() => lireTaux((identifiant) => ({ ...saisies, 'taux-par-eleve': 'abc' })[identifiant]), /montant alloué par élève est illisible/);
    assert.deepEqual(CHAMPS_TAUX.map((c) => c.cle), ['tauxParEleve', 'tauxAdministratif', 'tauxExtraScolaire']);
  });

  it('aucun taux écrit en dur dans les pages et les scripts', () => {
    for (const fichier of fichiers.filter((f) => ['.html', '.js'].includes(extname(f)))) {
      assert.doesNotMatch(readFileSync(fichier, 'utf8'), /\b(52|12|42)[,.]50\b/, nomRelatif(fichier));
    }
  });

  it('l’administration a les trois champs de taux, et son récapitulatif lit les taux de l’année', () => {
    const page = lire('administration.html');
    for (const { identifiant } of CHAMPS_TAUX) assert.match(page, new RegExp(`<mg-input-numeric identifier="${identifiant}"[^>]*type="decimal"`), identifiant);
    const script = lire('js', 'administration.js');
    assert.match(script, /lireTaux\(/);
    const calculs = lire('js', 'calculs.js');
    for (const cle of ['tauxParEleve', 'tauxAdministratif', 'tauxExtraScolaire']) assert.ok(calculs.includes(`v.taux.${cle}`), cle);
  });

  it('« Créer l’année suivante » propose les taux de l’année en cours et les envoie', () => {
    const script = lire('js', 'cloture.js');
    assert.match(script, /CHAMPS_TAUX/);
    assert.match(script, /tauxProposes\[/);
    assert.match(script, /lireTaux\(/);
  });

  it('les pages École et Extra-scolaire affichent le taux par élève reçu de l’API', () => {
    assert.match(lire('js', 'budget-a-part.js'), /vue\.taux/);
  });
});

describe('« Créer l’année suivante » : montant alloué affiché dès la saisie des élèves, et surchargeable', async () => {
  const { montantForceSaisi } = await import(pathToFileURL(join(DOSSIER_PUBLIC, 'js', 'calculs.js')).href);

  it('montantForceSaisi : vide ou égal au calcul affiché = pas de forçage ; un autre montant = forcé', () => {
    assert.equal(montantForceSaisi(null, 735000), null, 'champ vidé : retour au calcul');
    assert.equal(montantForceSaisi(735000, 735000), null, 'le calcul affiché n’est pas un forçage');
    assert.equal(montantForceSaisi(750000, 735000), 750000, 'un montant tapé à la main est forcé');
    assert.equal(montantForceSaisi(750000, null), 750000, 'avant tout calcul, un montant tapé est forcé');
  });

  it('l’aperçu remplit le champ avec le calcul du serveur tant qu’il n’est pas forcé', () => {
    const script = readFileSync(join(DOSSIER_PUBLIC, 'js', 'cloture.js'), 'utf8');
    assert.match(script, /montantForceSaisi\(/);
    assert.match(script, /champMontant\.value = saisieEnEuros\(vue\.montantCalcule\)/);
    assert.doesNotMatch(script, /Laissez vide pour le calcul/);
  });
});

describe('« Créer l’année suivante » : libellés et champs alignés comme dans l’administration', () => {
  it('les champs de l’école portent la classe des formulaires aux libellés en ligne', () => {
    const script = readFileSync(join(DOSSIER_PUBLIC, 'js', 'cloture.js'), 'utf8');
    assert.ok(script.includes("const ecole = creer('div', { class: 'ajout formulaire-en-ligne' });"));
  });
});

describe('récapitulatif du calcul de l’année : identique dans l’administration et la création d’année', async () => {
  const { lignesRecapitulatif } = await import(pathToFileURL(join(DOSSIER_PUBLIC, 'js', 'calculs.js')).href);
  const n = (lignes) => lignes.map(([terme, valeur]) => [terme, valeur.replace(/\s/g, ' ')]);
  const VUE = {
    taux: { tauxParEleve: 5250, tauxAdministratif: 1250, tauxExtraScolaire: 4250 },
    montantAlloueForce: null, montantAlloue: 735000, montantCalcule: 735000, administratif: 175000, aPartager: 560000,
    enveloppe1: 420000, enveloppe2: 140000, reversements: [], elevesTranche1Total: 140, tranche2Repartie: false, extraScolaire: 595000,
  };

  it('lignesRecapitulatif : chaque montant avec son calcul, aux taux de l’année', () => {
    assert.deepEqual(n(lignesRecapitulatif(VUE)), [
      ['Montant alloué', '7 350,00 € (nombre d\'élèves dans l\'école * 52.50)'],
      ['Budget École', '1 750,00 € (nombre d\'élèves dans l\'école * 12.50)'],
      ['Budget Professeurs (à partager en 2 tranches)', '5 600,00 € (Montant alloué - Budget École)'],
      ['Tranche 1 (janvier, 75 %)', '4 200,00 €'],
      ['Tranche 2 (septembre, 25 %)', '1 400,00 €, non répartie'],
      ['Budget Extra-scolaire', '5 950,00 € (nombre d\'élèves dans l\'école * 42.50)'],
    ]);
  });

  it('lignesRecapitulatif : montant forcé, reversement, et « À saisir » sans élèves', () => {
    const lignes = n(lignesRecapitulatif({ ...VUE, montantAlloueForce: 800000, montantAlloue: 800000, reversements: [{ prenom: 'Paul', nom: 'Durand', montant: 15000 }], tranche2Repartie: true }));
    assert.equal(lignes[0][1], '8 000,00 € (forcé, calcul (nombre d\'élèves dans l\'école * 52.50): 7 350,00 €)');
    assert.equal(lignes[4][1], '1 400,00 € + 150,00 € reversés par Paul Durand pour fermeture de classe');
    const vide = n(lignesRecapitulatif({ ...VUE, montantAlloue: null, montantCalcule: null, administratif: null, aPartager: null, enveloppe1: null, enveloppe2: null, extraScolaire: null, elevesTranche1Total: 0 }));
    assert.deepEqual(vide.map(([, valeur]) => valeur.split(' (')[0]), ['À saisir', 'À saisir', 'À saisir', 'À saisir', 'À saisir', 'À saisir']);
  });

  it('les deux écrans dessinent leur récapitulatif avec lignesRecapitulatif, sous un espace de deux lignes', () => {
    for (const fichier of ['administration.js', 'cloture.js']) {
      assert.match(readFileSync(join(DOSSIER_PUBLIC, 'js', fichier), 'utf8'), /lignesRecapitulatif\(/, fichier);
    }
    assert.match(readFileSync(join(DOSSIER_PUBLIC, 'commun.css'), 'utf8'), /\.detail-annee \{[^}]*margin-top: var\(--mg-b-size-40\)/);
  });
});

describe('« Créer l’année suivante » : ligne Total du tableau des professeurs', () => {
  const script = readFileSync(join(DOSSIER_PUBLIC, 'js', 'cloture.js'), 'utf8');

  it('le tableau a un pied « Total » (en-tête de ligne), avec le total des élèves et de la tranche 1', () => {
    assert.match(script, /creer\('tfoot'\)/);
    assert.match(script, /creer\('th', \{ scope: 'row' \}, 'Total'\)/);
  });

  it('les totaux viennent de l’aperçu du serveur, et s’effacent avec lui', () => {
    const dessin = script.slice(script.indexOf('function dessinerApercu'), script.indexOf('function afficherMontantCalcule'));
    assert.match(dessin, /totalEleves\.textContent = String\(vue\.elevesTranche1Total\)/);
    assert.match(dessin, /totalTranche1\.textContent = euros\(vue\.lignes\.reduce\(/);
    const vider = script.slice(script.indexOf('function viderApercu'), script.indexOf('function dessinerApercu'));
    assert.match(vider, /totalEleves\.textContent = '—'/);
    assert.match(vider, /totalTranche1\.textContent = '—'/);
  });
});

describe('tableaux d’effectifs : en-tête et pied au rose de l’école', () => {
  const css = readFileSync(join(DOSSIER_PUBLIC, 'commun.css'), 'utf8');

  it('le rose (pink) est écrit une seule fois, dans une seule déclaration', () => {
    assert.equal(css.split(DECLARATION_ROSE_ECOLE).length - 1, 1);
    assert.equal((sansCommentaires(css).match(/\bpink\b/gi) ?? []).length, 1, 'jamais répété en dur');
    assert.doesNotMatch(css, /#EB0B6C/i, 'l’ancien rose a disparu');
  });

  it('en-tête et pied des tableaux marqués « tableau-rose » : fond rose pâle, texte foncé', () => {
    for (const part of ['header-cell', 'footer-cell']) {
      assert.ok(css.includes(`mg-table.tableau-rose::part(${part})`), part);
    }
    const regle = css.slice(css.indexOf('mg-table.tableau-rose::part(header-cell)'));
    const corps = regle.slice(0, regle.indexOf('}'));
    assert.ok(corps.includes(DECLARATION_ROSE_ECOLE), 'fond rose');
    assert.ok(corps.includes('color: var(--mg-b-color-dark);'), 'texte foncé, lisible sur le rose pâle');
  });

  it('« Effectifs par professeur » et « Les professeurs » portent la marque, et leur Total est un vrai pied de tableau', () => {
    const administration = readFileSync(join(DOSSIER_PUBLIC, 'js', 'administration.js'), 'utf8');
    assert.match(administration, /classe: 'tableau-rose'/);
    assert.match(administration, /pied: lignes\.length > 0 \? ligneTotal\(\) : null/);
    assert.doesNotMatch(administration, /lignes\.push\(ligneTotal\(\)\)/, 'le Total n’est plus une ligne du corps');
    assert.match(readFileSync(join(DOSSIER_PUBLIC, 'js', 'cloture.js'), 'utf8'), /creer\('mg-table', \{ 'full-width': '', class: 'tableau-rose' \}\)/);
  });
});

describe('« Professeurs et comptes » : ligne du haut au rose, comme les tableaux d’effectifs', () => {
  it('le tableau des professeurs porte la même marque que les tableaux d’effectifs', () => {
    const script = readFileSync(join(DOSSIER_PUBLIC, 'js', 'administration.js'), 'utf8');
    const dessin = script.slice(script.indexOf('function dessinerProfesseurs'), script.indexOf('async function chargerProfesseurs'));
    assert.match(dessin, /\{ classe: 'tableau-rose' \}/);
  });
});

describe('« Tranche 2 (septembre) » : en-tête et pied roses, ligne Total', () => {
  const script = readFileSync(join(DOSSIER_PUBLIC, 'js', 'tranche2.js'), 'utf8');

  it('le tableau porte la marque rose et un pied « Total » (en-tête de ligne)', () => {
    assert.match(script, /creer\('mg-table', \{ 'full-width': '', class: 'tableau-rose' \}\)/);
    assert.match(script, /creer\('tfoot'\)/);
    assert.match(script, /creer\('th', \{ scope: 'row' \}, 'Total'\)/);
  });

  it('les totaux de septembre et de la tranche 2 viennent de l’aperçu du serveur, et s’effacent avec lui', () => {
    const dessin = script.slice(script.indexOf('function dessinerApercu'), script.indexOf('async function actualiserApercu'));
    assert.match(dessin, /totalSeptembre\.textContent = String\(apercu\.elevesTranche2Total\)/);
    assert.match(dessin, /totalTranche2\.textContent = euros\(total\)/);
    const effacer = script.slice(script.indexOf('function effacerApercu'), script.indexOf('function dessinerApercu'));
    assert.match(effacer, /totalSeptembre\.textContent = '—'/);
    assert.match(effacer, /totalTranche2\.textContent = '—'/);
  });
});

describe('pages École et Extra-scolaire : tableau des dépenses aux en-tête et pied roses', () => {
  it('le tableau des dépenses porte la marque rose, et garde son pied « Total »', () => {
    const script = readFileSync(join(DOSSIER_PUBLIC, 'js', 'budget-a-part.js'), 'utf8');
    assert.match(script, /creer\('mg-table', \{ 'full-width': '', class: 'tableau-rose' \}\)/);
    assert.match(script, /creer\('tfoot'\)/);
  });
});

describe('aperçu des justificatifs (voir sans télécharger)', async () => {
  const { peutApercevoir } = await import(pathToFileURL(join(DOSSIER_PUBLIC, 'js', 'apercu.js')).href);
  const apercu = readFileSync(join(DOSSIER_PUBLIC, 'js', 'apercu.js'), 'utf8');

  it('peutApercevoir : les PDF et les images, comme le serveur ; pas Word ni Excel', () => {
    for (const nomOrigine of ['Facture Été.PDF', 'photo.png', 'ticket.jpg', 'ticket.jpeg']) assert.equal(peutApercevoir({ nomOrigine }), true, nomOrigine);
    for (const nomOrigine of ['devis.docx', 'tableau.xlsx', 'sans-extension']) assert.equal(peutApercevoir({ nomOrigine }), false, nomOrigine);
    assert.equal(peutApercevoir(null), false, 'pas de justificatif');
  });

  it('la fenêtre demande le fichier en aperçu, se ferme par une croix et un bouton, et se vide à la fermeture', () => {
    assert.match(apercu, /\?apercu=1/);
    assert.match(apercu, /'close-button': ''/);
    assert.match(apercu, /addEventListener\('component-hide'/);
    assert.match(apercu, /'aria-pressed'/, 'la loupe dit si l’image est en taille réelle');
    assert.match(apercu, /creer\('a', \{ slot: 'actions', target: '_blank', rel: 'noopener' \}, 'Ouvrir en grand'\)/);
  });

  it('le bouton « Voir » est à côté de chaque justificatif affichable, sur tous les écrans', () => {
    for (const fichier of ['tableau-professeurs.js', 'budget-a-part.js', 'mon-espace.js']) {
      const script = readFileSync(join(DOSSIER_PUBLIC, 'js', fichier), 'utf8');
      assert.match(script, /peutApercevoir\(/, fichier);
      assert.match(script, /boutonApercu\(/, fichier);
    }
  });

  it('l’image s’ajuste à la fenêtre, et passe en taille réelle au clic', () => {
    const css = readFileSync(join(DOSSIER_PUBLIC, 'commun.css'), 'utf8');
    assert.match(css, /\.apercu__image \{[^}]*max-width: 100%/);
    assert.match(css, /\.apercu--taille-reelle \.apercu__image \{[^}]*max-width: none/);
    assert.match(css, /\.apercu__pdf \{/);
  });
});

describe('« Mon espace » : présentation comme les autres tableaux du site', () => {
  const page = readFileSync(join(DOSSIER_PUBLIC, 'mon-espace.html'), 'utf8');
  const script = readFileSync(join(DOSSIER_PUBLIC, 'js', 'mon-espace.js'), 'utf8');

  it('une ligne d’espace entre la salutation et le choix de l’année', () => {
    assert.match(page, /<p id="salutation" class="salutation"><\/p>/);
    assert.match(readFileSync(join(DOSSIER_PUBLIC, 'commun.css'), 'utf8'), /\.salutation \{[^}]*margin-bottom: var\(--mg-b-size-24\)/);
  });

  it('le tableau des dépenses a l’en-tête et le pied roses, et un Total venu du serveur', () => {
    assert.match(script, /creer\('mg-table', \{ 'full-width': '', class: 'tableau-rose' \}\)/);
    assert.match(script, /creer\('tfoot'\)/);
    assert.match(script, /creer\('th', \{ scope: 'row' \}, 'Total'\)/);
    assert.match(script, /euros\(espace\.depense\)/);
    assert.doesNotMatch(script, /\.reduce\(/, 'aucun total recalculé dans la page');
  });
});

describe('encarts de solde et de budget : une liste alignée, partout', () => {
  const lire = (...chemin) => readFileSync(join(DOSSIER_PUBLIC, ...chemin), 'utf8');
  const encart = lire('js', 'encart.js');

  it('encart.js construit une liste de définitions : libellé à gauche, montant à droite, dernière ligne mise en valeur', () => {
    assert.match(encart, /export function encartMontants\(/);
    assert.match(encart, /creer\('dl', \{ class: 'solde__liste' \}\)/);
    assert.match(encart, /'solde__ligne solde__ligne--final'/);
    assert.match(encart, /solde__alerte/, 'un montant final négatif passe en couleur d’alerte');
    assert.doesNotMatch(encart, /mg-button|mg-modal|mg-form|mg-input|'POST'|'PUT'|'PATCH'|'DELETE'/, 'lecture seule (sert aussi dans Mon espace)');
  });

  it('Mon espace, Saisir une dépense, École et Extra-scolaire l’utilisent, sans paragraphes « Libellé : montant »', () => {
    for (const fichier of ['mon-espace.js', 'saisie.js', 'budget-a-part.js']) {
      const script = lire('js', fichier);
      assert.match(script, /encartMontants\(/, fichier);
      assert.doesNotMatch(script, /solde__restant/, `${fichier} : l’ancien encart a disparu`);
    }
  });

  it('le CSS aligne les montants à droite, aère les lignes et sépare la dernière par un trait', () => {
    const css = lire('commun.css');
    assert.match(css, /\.solde__ligne \{[^}]*justify-content: space-between/);
    assert.match(css, /\.solde__ligne dd \{[^}]*text-align: right/);
    assert.match(css, /\.solde__liste \{[^}]*gap: var\(--mg-b-size-12\)/);
    assert.match(css, /\.solde__ligne--final \{[^}]*border-top: var\(--mg-b-size-border\) solid var\(--mg-b-color-neutral-30\)/);
    assert.match(css, /\.solde__ligne--final \{[^}]*font-size: var\(--mg-b-font-size-h3\)/);
  });
});

describe('accueil : les cartes des pages professeurs commencent par « Professeur - »', () => {
  it('la carte de la vue d’ensemble s’intitule « Professeur - Vue d’ensemble » (titre et lien)', () => {
    const accueil = readFileSync(join(DOSSIER_PUBLIC, 'index.html'), 'utf8');
    assert.match(accueil, /<h2>Professeur - Vue d’ensemble<\/h2>/);
    assert.match(accueil, /href="vue-ensemble.html">Professeur - Vue d’ensemble<\/a>/);
  });
});
