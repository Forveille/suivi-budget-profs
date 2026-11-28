import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  anneeScolairePour,
  anneePrecedente,
  anneeSuivante,
  estAnneeValide,
} from '../../src/domaine/annees.js';

test('anneeScolairePour bascule au 1er août', () => {
  assert.equal(anneeScolairePour(new Date(2026, 6, 31)), '2025-2026');
  assert.equal(anneeScolairePour(new Date(2026, 7, 1)), '2026-2027');
  assert.equal(anneeScolairePour(new Date(2026, 11, 31)), '2026-2027');
  assert.equal(anneeScolairePour(new Date(2027, 0, 1)), '2026-2027');
});

test('anneePrecedente et anneeSuivante', () => {
  assert.equal(anneePrecedente('2026-2027'), '2025-2026');
  assert.equal(anneeSuivante('2026-2027'), '2027-2028');
});

test('estAnneeValide refuse les formats incohérents', () => {
  assert.equal(estAnneeValide('2026-2027'), true);
  for (const mauvais of ['2026', '2026-2028', 'toto', '', null, 20262027])
    assert.equal(estAnneeValide(mauvais), false);
});
