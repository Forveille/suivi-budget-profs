import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  anneePour,
  anneePrecedente,
  anneeSuivante,
  estAnneeValide,
} from '../../src/domaine/annees.js';

test('anneePour rend l’année civile de la date', () => {
  assert.equal(anneePour(new Date(2026, 0, 1)), '2026');
  assert.equal(anneePour(new Date(2026, 11, 31)), '2026');
});

test('anneePrecedente et anneeSuivante', () => {
  assert.equal(anneePrecedente('2026'), '2025');
  assert.equal(anneeSuivante('2026'), '2027');
});

test('estAnneeValide n’accepte que quatre chiffres entre 2000 et 2999', () => {
  assert.equal(estAnneeValide('2026'), true);
  for (const mauvais of ['2026-2027', '26', '1999', '3000', 'toto', '', 2026, null])
    assert.equal(estAnneeValide(mauvais), false);
});
