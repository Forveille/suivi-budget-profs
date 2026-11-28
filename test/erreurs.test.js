import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ErreurApplicative,
  erreurValidation,
  erreurAuthentification,
  erreurInterdit,
  erreurIntrouvable,
  erreurConflit,
} from '../src/erreurs.js';

const fabriques = [
  ['erreurValidation', erreurValidation, 400],
  ['erreurAuthentification', erreurAuthentification, 401],
  ['erreurInterdit', erreurInterdit, 403],
  ['erreurIntrouvable', erreurIntrouvable, 404],
  ['erreurConflit', erreurConflit, 409],
];

for (const [nom, fabrique, statut] of fabriques) {
  test(`${nom} rend une ErreurApplicative de statut ${statut}`, () => {
    const erreur = fabrique('Message de test');
    assert.ok(erreur instanceof ErreurApplicative);
    assert.ok(erreur instanceof Error);
    assert.equal(erreur.statut, statut);
    assert.equal(erreur.message, 'Message de test');
    assert.deepEqual(erreur.details, {});
  });
}

for (const [nom, fabrique] of fabriques.filter(([n]) =>
  ['erreurValidation', 'erreurIntrouvable', 'erreurConflit'].includes(n),
)) {
  test(`${nom} transmet les details`, () => {
    const details = { champ: 'montant' };
    assert.deepEqual(fabrique('Message', details).details, details);
  });
}
