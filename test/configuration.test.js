import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lireConfiguration, creerRedirectionHttps } from '../src/configuration.js';
import { construireApplication } from '../src/application.js';

const PFX_ESSAI = path.join(path.dirname(fileURLToPath(import.meta.url)), 'aide', 'certificat-essai.pfx');

describe('configuration du serveur (hôte, port, HTTPS, redirection)', () => {
  it('should écouter en local, sur le port 3000, sans HTTPS, par défaut', () => {
    assert.deepEqual(lireConfiguration({}), { hote: '127.0.0.1', port: 3000, https: null, portRedirection: null });
  });

  it('should lire l’hôte, le port et le port de redirection de l’environnement', () => {
    const configuration = lireConfiguration({ HOTE: '0.0.0.0', PORT: '443', PORT_REDIRECTION_HTTP: '80' });
    assert.deepEqual([configuration.hote, configuration.port, configuration.portRedirection], ['0.0.0.0', 443, 80]);
  });

  it('should charger le certificat PFX et son mot de passe quand HTTPS_PFX est donné', () => {
    const { https: options } = lireConfiguration({ HTTPS_PFX: PFX_ESSAI, HTTPS_PFX_MDP: 'essai' });
    assert.ok(Buffer.isBuffer(options.pfx) && options.pfx.length > 0);
    assert.equal(options.passphrase, 'essai');
  });

  it('should refuser un certificat introuvable avec un message qui nomme le fichier', () => {
    assert.throws(() => lireConfiguration({ HTTPS_PFX: 'C:/nulle-part/certificat.pfx' }), /Certificat HTTPS introuvable : « C:\/nulle-part\/certificat\.pfx »/);
  });

  it('should refuser un port illisible', () => {
    assert.throws(() => lireConfiguration({ PORT: 'abc' }), /PORT/);
    assert.throws(() => lireConfiguration({ PORT_REDIRECTION_HTTP: '-1' }), /PORT_REDIRECTION_HTTP/);
  });
});

describe('redirection http → https', () => {
  const serveurs = [];
  after(() => Promise.all(serveurs.map((s) => new Promise((r) => s.close(r)))));

  const demander = (port, chemin, hote) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: chemin, headers: { host: hote } }, (reponse) => {
      reponse.resume();
      resolve({ statut: reponse.statusCode, adresse: reponse.headers.location });
    }).on('error', reject);
  });

  const demarrer = async (portHttps) => {
    const serveur = http.createServer(creerRedirectionHttps(portHttps));
    serveurs.push(serveur);
    await new Promise((r) => serveur.listen(0, '127.0.0.1', r));
    return serveur.address().port;
  };

  it('should renvoyer vers la même page en https, sans numéro de port pour 443', async () => {
    const port = await demarrer(443);
    assert.deepEqual(await demander(port, '/saisie.html?annee=2026', 'pc-direction'), { statut: 301, adresse: 'https://pc-direction/saisie.html?annee=2026' });
    assert.deepEqual(await demander(port, '/', 'pc-direction:80'), { statut: 301, adresse: 'https://pc-direction/' }, 'le port http est retiré');
  });

  it('should garder le port https quand ce n’est pas 443', async () => {
    const port = await demarrer(8443);
    assert.deepEqual(await demander(port, '/', 'localhost:8080'), { statut: 301, adresse: 'https://localhost:8443/' });
  });
});

describe('application servie en HTTPS', () => {
  it('should répondre en https avec le certificat donné', async () => {
    const app = construireApplication({ db: null, secretCookie: 'x'.repeat(32), https: { pfx: readFileSync(PFX_ESSAI), passphrase: 'essai' } });
    await app.listen({ host: '127.0.0.1', port: 0 });
    try {
      const { port } = app.server.address();
      const statut = await new Promise((resolve, reject) => {
        https.get({ host: '127.0.0.1', port, path: '/connexion.html', rejectUnauthorized: false }, (reponse) => {
          reponse.resume();
          resolve(reponse.statusCode);
        }).on('error', reject);
      });
      assert.equal(statut, 200);
    } finally {
      await app.close();
    }
  });
});

describe('redirection : un port 80 déjà pris ne fait pas tomber le site', () => {
  it('should avertir et continuer quand le port de redirection est occupé', async () => {
    const { demarrerRedirection } = await import('../src/configuration.js');
    const occupant = http.createServer();
    await new Promise((r) => occupant.listen(0, '127.0.0.1', r));
    const { port } = occupant.address();
    const avertissement = await new Promise((resolve) => {
      demarrerRedirection({ portHttps: 443, port, hote: '127.0.0.1', avertir: resolve });
    });
    await new Promise((r) => occupant.close(r));
    assert.match(avertissement, new RegExp(`Redirection http → https impossible sur le port ${port}`));
    assert.match(avertissement, /le site reste joignable en https/);
  });
});
