import { describe, it, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { creerStockage } from '../src/stockage.js';
import { cheminRebut } from '../src/domaine/fichiers.js';
import { creerDossierTemporaire, supprimerDossierTemporaire, listerFichiers } from './aide/multipart.js';

describe('stockage des justificatifs', () => {
  let dossier;
  let stockage;
  const ID = '665f1c2e8a1b2c3d4e5f6a7b';

  beforeEach(async () => {
    dossier = await creerDossierTemporaire();
    stockage = creerStockage({ racine: dossier });
  });
  afterEach(() => supprimerDossierTemporaire(dossier));

  const deposer = (extra = {}) => stockage.enregistrerDocument({
    tampon: Buffer.from('contenu'), nomOrigine: 'Facture Été.pdf', typeMime: 'application/pdf', anneeScolaire: '2026-2027', idDepense: ID, ...extra,
  });

  it('enregistrerDocument écrit sous le chemin attendu et rend ses métadonnées', async () => {
    const document = await deposer();
    assert.deepEqual(document, {
      nomOrigine: 'Facture Été.pdf',
      cheminRelatif: `2026-2027/${ID}-Facture-Ete.pdf`,
      taille: 7,
      typeMime: 'application/pdf',
    });
    assert.equal(await readFile(stockage.cheminAbsolu(document.cheminRelatif), 'utf8'), 'contenu');
  });

  it('enregistrerDocument refuse une extension interdite sans rien écrire', async () => {
    await assert.rejects(deposer({ nomOrigine: 'virus.exe' }), (e) => e.statut === 400);
    assert.deepEqual(await listerFichiers(dossier), []);
  });

  it('enregistrerDocument n’écrase jamais un fichier existant', async () => {
    const premier = await deposer({ tampon: Buffer.from('un') });
    const second = await deposer({ tampon: Buffer.from('deux') });
    assert.notEqual(second.cheminRelatif, premier.cheminRelatif);
    assert.equal(await readFile(stockage.cheminAbsolu(premier.cheminRelatif), 'utf8'), 'un');
    assert.equal(await readFile(stockage.cheminAbsolu(second.cheminRelatif), 'utf8'), 'deux');
  });

  it('enregistrerDocument ne recopie pas un type MIME mal formé', async () => {
    const document = await deposer({ typeMime: 'text/html\r\nX-Pirate: 1' });
    assert.equal(document.typeMime, 'application/octet-stream');
  });

  it('mettreAuRebut déplace le fichier sous supprimes sans jamais l’effacer', async () => {
    const document = await deposer();
    const rebut = await stockage.mettreAuRebut(document.cheminRelatif);
    assert.match(rebut, new RegExp(`^2026-2027/supprimes/\\d{8}-\\d{6}-${ID}-Facture-Ete\\.pdf$`));
    assert.deepEqual(await listerFichiers(dossier), [rebut]);
    assert.equal(await readFile(stockage.cheminAbsolu(rebut), 'utf8'), 'contenu');
  });

  it('mettreAuRebut ne remplace jamais un fichier déjà au rebut, même à la même seconde', async () => {
    // Horloge figée : les trois mises au rebut visent exactement la même cible, le suffixage est donc forcé.
    const instant = new Date('2026-11-27T10:00:00Z');
    mock.timers.enable({ apis: ['Date'], now: instant });
    try {
      const contenus = ['un', 'deux', 'trois'];
      const rebuts = [];
      for (const contenu of contenus) {
        const document = await deposer({ tampon: Buffer.from(contenu) });
        rebuts.push(await stockage.mettreAuRebut(document.cheminRelatif));
      }
      const cible = cheminRebut('2026-2027', `${ID}-Facture-Ete.pdf`, instant);
      assert.equal(rebuts[0], cible);
      assert.equal(rebuts[1], cible.replace('.pdf', '-2.pdf'));
      assert.equal(rebuts[2], cible.replace('.pdf', '-3.pdf'));
      assert.deepEqual(await listerFichiers(dossier), [...rebuts].sort());
      const relus = await Promise.all(rebuts.map((rebut) => readFile(stockage.cheminAbsolu(rebut), 'utf8')));
      assert.deepEqual(relus, contenus);
    } finally {
      mock.timers.reset();
    }
  });

  it('mettreAuRebut échoue sur un fichier absent sans rien créer', async () => {
    await assert.rejects(stockage.mettreAuRebut(`2026-2027/${ID}-absent.pdf`), (e) => e.code === 'ENOENT');
    assert.deepEqual(await listerFichiers(dossier), []);
  });

  it('deplacerVersAnnee déplace le fichier dans le dossier de la nouvelle année', async () => {
    const document = await deposer();
    const nouveau = await stockage.deplacerVersAnnee(document.cheminRelatif, '2027-2028');
    assert.equal(nouveau, `2027-2028/${ID}-Facture-Ete.pdf`);
    assert.deepEqual(await listerFichiers(dossier), [nouveau]);
    assert.equal(await readFile(stockage.cheminAbsolu(nouveau), 'utf8'), 'contenu');
  });

  it('deplacerVersAnnee n’écrase pas un fichier de même nom dans l’année cible', async () => {
    const document = await deposer();
    await mkdir(path.join(dossier, '2027-2028'), { recursive: true });
    await writeFile(path.join(dossier, '2027-2028', `${ID}-Facture-Ete.pdf`), 'occupant');
    const nouveau = await stockage.deplacerVersAnnee(document.cheminRelatif, '2027-2028');
    assert.notEqual(nouveau, `2027-2028/${ID}-Facture-Ete.pdf`);
    assert.equal(await readFile(stockage.cheminAbsolu(nouveau), 'utf8'), 'contenu');
    assert.equal(await readFile(path.join(dossier, '2027-2028', `${ID}-Facture-Ete.pdf`), 'utf8'), 'occupant');
  });

  it('deplacerVersAnnee refuse une année qui sortirait du dossier', async () => {
    const document = await deposer();
    await assert.rejects(stockage.deplacerVersAnnee(document.cheminRelatif, '../dehors'), (e) => e.statut === 400);
    assert.deepEqual(await listerFichiers(dossier), [document.cheminRelatif]);
  });

  it('cheminAbsolu refuse un chemin qui sort du dossier des documents', () => {
    for (const piege of ['../secret.txt', '2026-2027/../../secret.txt', '/etc/passwd', '', undefined]) {
      assert.throws(() => stockage.cheminAbsolu(piege), /hors du dossier/, String(piege));
    }
  });

  it('servirDocument ne dépend que de (reponse, document) : ni session, ni rôle, ni requête', async () => {
    const document = await deposer();
    const entetes = {};
    let envoye;
    const reponse = {
      header(nom, valeur) { entetes[nom] = valeur; return this; },
      send(flux) { envoye = flux; return this; },
    };
    assert.equal(stockage.servirDocument.length, 2);
    const rendu = await stockage.servirDocument(reponse, document);
    assert.equal(rendu, reponse);
    assert.equal(entetes['Content-Disposition'], "attachment; filename*=UTF-8''Facture%20%C3%89t%C3%A9.pdf");
    assert.equal(entetes['Content-Type'], 'application/pdf');
    assert.equal(entetes['Content-Length'], 7);
    let lu = '';
    for await (const morceau of envoye) lu += morceau;
    assert.equal(lu, 'contenu');
  });

  it('servirDocument rend 404 quand le fichier a disparu du disque', async () => {
    const reponse = { header() { return this; }, send() { throw new Error('rien ne doit être envoyé'); } };
    await assert.rejects(
      stockage.servirDocument(reponse, { nomOrigine: 'a.pdf', typeMime: 'application/pdf', cheminRelatif: `2026-2027/${ID}-a.pdf` }),
      (e) => e.statut === 404,
    );
  });

  it('sans dossier configuré, aucune écriture n’est tentée', async () => {
    await assert.rejects(creerStockage().enregistrerDocument({
      tampon: Buffer.from('x'), nomOrigine: 'a.pdf', typeMime: 'application/pdf', anneeScolaire: '2026-2027', idDepense: ID,
    }), /non configuré/);
  });
});
