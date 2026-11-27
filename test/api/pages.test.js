import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { creerApplication } from '../aide/application.js';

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

  for (const page of ['connexion.html', 'mot-de-passe.html', 'index.html']) {
    it(`GET /${page} est servie en 200, text/html, lang="fr"`, async () => {
      app = creerApplication(null);
      const reponse = await app.inject({ method: 'GET', url: `/${page}` });
      assert.equal(reponse.statusCode, 200);
      assert.match(reponse.headers['content-type'], /^text\/html/);
      assert.match(reponse.body, /<html lang="fr">/);
    });
  }

  it('sert les scripts du front en JavaScript', async () => {
    app = creerApplication(null);
    for (const script of ['api.js', 'commun.js']) {
      const reponse = await app.inject({ method: 'GET', url: `/js/${script}` });
      assert.equal(reponse.statusCode, 200, script);
      assert.match(reponse.headers['content-type'], /javascript/, script);
    }
  });

  it('chaque page déclare lang="fr" et un titre', () => {
    assert.ok(pages.length >= 3, 'au moins les trois pages du socle');
    for (const page of pages) {
      const source = readFileSync(page, 'utf8');
      assert.match(source, /<html lang="fr">/, nomRelatif(page));
      assert.match(source, /<title>[^<]+<\/title>/, nomRelatif(page));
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

  it('aucun fichier de public/ ne contient de couleur en dur ni de thème sombre', () => {
    const couleurs = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\brgba?\(|\bhsla?\(/i;
    const texte = fichiers.filter((chemin) => EXTENSIONS_TEXTE.has(extname(chemin)));
    assert.ok(texte.length > 0);
    for (const fichier of texte) {
      const source = readFileSync(fichier, 'utf8');
      assert.doesNotMatch(source, couleurs, `${nomRelatif(fichier)} contient une couleur en dur`);
      assert.doesNotMatch(source, /prefers-color-scheme/, `${nomRelatif(fichier)} : thème clair uniquement`);
    }
  });

  it('commun.css n’emploie que des variables --mg-b-*', () => {
    const source = readFileSync(join(DOSSIER_PUBLIC, 'commun.css'), 'utf8');
    const variables = [...source.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]);
    assert.ok(variables.length > 0);
    for (const variable of variables) assert.match(variable, /^--mg-b-/, `variable maison : ${variable}`);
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
