import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enCentimes, enEuros } from '../../src/domaine/montants.js';

test('enCentimes accepte le format français', () => {
  assert.equal(enCentimes('48,90'), 4890);
  assert.equal(enCentimes('1\u00a0234,56'), 123456);
  assert.equal(enCentimes('1 234,56'), 123456);
  assert.equal(enCentimes('1\u202f234,56'), 123456);
  assert.equal(enCentimes('500'), 50000);
  assert.equal(enCentimes('48.90'), 4890);
  assert.equal(enCentimes('0,5'), 50);
  assert.equal(enCentimes(12.5), 1250);
});

test('enCentimes refuse zéro, négatif et non numérique', () => {
  for (const mauvais of ['0', '-5', 'abc', '', null, '12,345'])
    assert.throws(() => enCentimes(mauvais), (e) => e.statut === 400);
});

test('enEuros formate avec deux décimales et séparateur de milliers', () => {
  assert.equal(enEuros(123456), '1\u00a0234,56');
  assert.equal(enEuros(-1200), '-12,00');
  assert.equal(enEuros(0), '0,00');
  assert.equal(enEuros(5), '0,05');
  assert.equal(enEuros(-123456789), '-1\u00a0234\u00a0567,89');
});
