import { describe, it, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assainirNomFichier, verifierFichier, cheminDocument, cheminRebut,
  TAILLE_MAX_OCTETS, EXTENSIONS_AUTORISEES,
} from '../../src/domaine/fichiers.js';

function erreurDe(fonction) {
  try { fonction(); } catch (erreur) { return erreur; }
  assert.fail('une erreur était attendue');
}

test('assainirNomFichier neutralise les séparateurs et la remontée de dossier', () => {
  assert.equal(assainirNomFichier('../../etc/passwd'), 'etc-passwd');
  assert.equal(assainirNomFichier('C:\\temp\\facture.pdf'), 'C-temp-facture.pdf');
});

test('assainirNomFichier translittère les accents et les espaces', () => {
  assert.equal(assainirNomFichier('Facture Été 2026 (copie).pdf'), 'Facture-Ete-2026-copie.pdf');
});

test('assainirNomFichier met l’extension en minuscules', () => {
  assert.equal(assainirNomFichier('Scan.PDF'), 'Scan.pdf');
});

test('assainirNomFichier ne rend jamais une chaîne vide', () => {
  assert.equal(assainirNomFichier('...'), 'document');
  assert.equal(assainirNomFichier('   '), 'document');
  assert.equal(assainirNomFichier('  .pdf'), 'document.pdf');
});

test('verifierFichier refuse une extension non autorisée', () => {
  const erreur = erreurDe(() => verifierFichier({ nomOrigine: 'virus.exe', typeMime: 'application/x-msdownload', taille: 10 }));
  assert.equal(erreur.statut, 400);
  assert.match(erreur.message, /exe/);
  assert.ok(JSON.stringify(erreur.details).includes('extension'));
});

test('verifierFichier refuse un fichier sans extension', () => {
  assert.equal(erreurDe(() => verifierFichier({ nomOrigine: 'facture', typeMime: 'application/pdf', taille: 10 })).statut, 400);
});

test('verifierFichier refuse au-delà de 10 Mo', () => {
  const erreur = erreurDe(() => verifierFichier({ nomOrigine: 'a.pdf', typeMime: 'application/pdf', taille: TAILLE_MAX_OCTETS + 1 }));
  assert.equal(erreur.statut, 400);
  assert.match(erreur.message, /\(10,01 Mo\) : la limite est de 10 Mo/, 'la taille arrondie par excès doit dépasser la limite affichée');
  assert.ok(JSON.stringify(erreur.details).includes('taille'));
});

test('verifierFichier accepte exactement 10 Mo', () => {
  verifierFichier({ nomOrigine: 'a.pdf', typeMime: 'application/pdf', taille: TAILLE_MAX_OCTETS });
});

test('verifierFichier signale l’extension d’abord quand les deux critères sont en faute', () => {
  const erreur = erreurDe(() => verifierFichier({ nomOrigine: 'a.exe', typeMime: 'x', taille: TAILLE_MAX_OCTETS + 1 }));
  assert.match(erreur.message, /exe/);
});

test('verifierFichier accepte pdf, jpg, jpeg, png, docx, xlsx sans tenir compte de la casse', () => {
  for (const extension of ['pdf', 'jpg', 'jpeg', 'png', 'docx', 'XLSX']) {
    verifierFichier({ nomOrigine: `a.${extension}`, typeMime: 'x', taille: 1 });
  }
  assert.deepEqual([...EXTENSIONS_AUTORISEES].sort(), ['docx', 'jpeg', 'jpg', 'pdf', 'png', 'xlsx']);
});

test('cheminDocument préfixe par l’identifiant de la dépense sous l’année', () => {
  assert.equal(cheminDocument('2026', 'abc123', 'Facture Été.pdf'), '2026/abc123-Facture-Ete.pdf');
  assert.ok(!cheminDocument('2026', 'abc123', '../../x.pdf').includes('..'));
});

test('cheminRebut range sous supprimes avec un horodatage triable', () => {
  assert.equal(cheminRebut('2026', 'Facture Été.pdf', new Date('2026-11-27T14:30:00Z')),
               '2026/supprimes/20261127-143000-Facture-Ete.pdf');
});

test('cheminDocument refuse une année ou un identifiant qui pourrait sortir du dossier', () => {
  for (const [annee, id] of [['..', 'x'], ['/abs', 'x'], ['../..', 'x'], ['2026', '..'], ['2026', 'a/b'], ['2026', ''], ['2026', undefined]]) {
    const erreur = erreurDe(() => cheminDocument(annee, id, 'a.pdf'));
    assert.equal(erreur.statut, 400);
  }
});

test('cheminRebut refuse une année qui pourrait sortir du dossier', () => {
  for (const annee of ['..', '/abs', '../..', '']) {
    assert.equal(erreurDe(() => cheminRebut(annee, 'a.pdf', new Date())).statut, 400);
  }
});

test('verifierFichier refuse une taille non numérique ou négative', () => {
  for (const taille of [undefined, NaN, -1, Infinity]) {
    const erreur = erreurDe(() => verifierFichier({ nomOrigine: 'a.pdf', typeMime: 'x', taille }));
    assert.equal(erreur.statut, 400);
  }
});

describe('typeApercu : quels justificatifs s’affichent dans la page', async () => {
  const { typeApercu } = await import('../../src/domaine/fichiers.js');

  it('should afficher les PDF et les images, d’après l’extension vérifiée à l’envoi', () => {
    assert.equal(typeApercu('Facture Été.PDF'), 'application/pdf');
    assert.equal(typeApercu('photo.png'), 'image/png');
    assert.equal(typeApercu('ticket.jpg'), 'image/jpeg');
    assert.equal(typeApercu('ticket.jpeg'), 'image/jpeg');
  });

  it('should laisser les autres fichiers en téléchargement', () => {
    for (const nom of ['devis.docx', 'tableau.xlsx', 'page.html', 'sans-extension', '']) assert.equal(typeApercu(nom), null, nom);
  });
});
