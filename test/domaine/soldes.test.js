import test from 'node:test';
import assert from 'node:assert/strict';
import { calculerSoldes, restantPour } from '../../src/domaine/soldes.js';

const dot = (anneeScolaire, montantInitial, reportActif = false) => ({ anneeScolaire, montantInitial, reportActif });
const dep = (anneeScolaire, montant) => ({ anneeScolaire, montant });

test('restant = dotation - dépenses, sans report', () => {
  const soldes = calculerSoldes([dot('2026-2027', 50000)], [dep('2026-2027', 30000), dep('2026-2027', 4890)]);
  assert.deepEqual(soldes['2026-2027'], {
    anneeScolaire: '2026-2027', montantInitial: 50000, report: 0, dotation: 50000, depense: 34890, restant: 15110,
  });
});

test('un report actif prend le restant réel de l’année précédente', () => {
  const dotations = [dot('2025-2026', 50000), dot('2026-2027', 50000, true)];
  const soldes = calculerSoldes(dotations, [dep('2025-2026', 45770)]);
  assert.equal(soldes['2025-2026'].restant, 4230);
  assert.deepEqual(soldes['2026-2027'], {
    anneeScolaire: '2026-2027', montantInitial: 50000, report: 4230, dotation: 54230, depense: 0, restant: 54230,
  });
});

test('un report inactif ignore le restant de l’année précédente', () => {
  const dotations = [dot('2025-2026', 50000), dot('2026-2027', 50000, false)];
  const soldes = calculerSoldes(dotations, [dep('2025-2026', 45770)]);
  assert.equal(soldes['2026-2027'].report, 0);
  assert.equal(soldes['2026-2027'].dotation, 50000);
});

test('les reports s’enchaînent sur trois années', () => {
  const dotations = [dot('2024-2025', 1000), dot('2025-2026', 1000, true), dot('2026-2027', 1000, true)];
  const soldes = calculerSoldes(dotations, [dep('2024-2025', 400), dep('2025-2026', 500)]);
  assert.equal(soldes['2024-2025'].restant, 600);
  assert.equal(soldes['2025-2026'].restant, 1100);
  assert.equal(soldes['2026-2027'].report, 1100);
  assert.equal(soldes['2026-2027'].restant, 2100);
});

test('corriger une année passée réajuste les années suivantes', () => {
  const dotations = [dot('2025-2026', 1000), dot('2026-2027', 1000, true)];
  assert.equal(restantPour(dotations, [dep('2025-2026', 400)], '2026-2027'), 1600);
  assert.equal(restantPour(dotations, [dep('2025-2026', 300)], '2026-2027'), 1700);
});

test('un report en chaîne est coupé par une année à report inactif', () => {
  const dotations = [dot('2024-2025', 1000), dot('2025-2026', 1000, false), dot('2026-2027', 1000, true)];
  const soldes = calculerSoldes(dotations, []);
  assert.equal(soldes['2026-2027'].report, 1000);
  assert.equal(soldes['2026-2027'].restant, 2000);
});

test('un restant négatif se reporte et ampute la dotation suivante', () => {
  const dotations = [dot('2025-2026', 50000), dot('2026-2027', 50000, true)];
  const soldes = calculerSoldes(dotations, [dep('2025-2026', 51200)]);
  assert.equal(soldes['2025-2026'].restant, -1200);
  assert.equal(soldes['2026-2027'].report, -1200);
  assert.equal(soldes['2026-2027'].dotation, 48800);
});

test('reportActif sans dotation l’année précédente donne un report nul', () => {
  const soldes = calculerSoldes([dot('2026-2027', 50000, true)], [dep('2025-2026', 100)]);
  assert.equal(soldes['2026-2027'].report, 0);
  assert.equal(soldes['2026-2027'].dotation, 50000);
});

test('une année sans dotation mais avec des dépenses donne une dotation nulle et un restant négatif', () => {
  const soldes = calculerSoldes([], [dep('2026-2027', 700)]);
  assert.deepEqual(soldes['2026-2027'], {
    anneeScolaire: '2026-2027', montantInitial: 0, report: 0, dotation: 0, depense: 700, restant: -700,
  });
});

test('calculerSoldes rend une entrée par année connue de l’une ou l’autre liste', () => {
  const soldes = calculerSoldes([dot('2025-2026', 100)], [dep('2026-2027', 10), dep('2026-2027', 5)]);
  assert.deepEqual(Object.keys(soldes).sort(), ['2025-2026', '2026-2027']);
});

test('restantPour rend 0 pour une année inconnue', () => {
  assert.equal(restantPour([], [], '2026-2027'), 0);
});

test('une longue chaîne valide n’est jamais tronquée, quelle que soit sa longueur', () => {
  const dotations = [];
  for (let a = 1950; a < 2026; a++) dotations.push(dot(`${a}-${a + 1}`, 100, true));
  assert.equal(restantPour(dotations, [], '2025-2026'), 76 * 100);
  assert.equal(restantPour(dotations, [], '1975-1976'), 26 * 100);
});

test('une année malformée qui se désigne elle-même comme précédente ne boucle pas', () => {
  const soldes = calculerSoldes([dot('NaN-NaN', 100, true)], []);
  assert.equal(soldes['NaN-NaN'].restant, 100 * 51);
});

test('un report négatif cascade sur deux niveaux', () => {
  const dotations = [dot('2024-2025', 1000), dot('2025-2026', 1000, true), dot('2026-2027', 1000, true)];
  const soldes = calculerSoldes(dotations, [dep('2024-2025', 1500), dep('2025-2026', 1200)]);
  assert.equal(soldes['2024-2025'].restant, -500);
  assert.equal(soldes['2025-2026'].restant, -700); // 1000 - 500 - 1200
  assert.equal(soldes['2026-2027'].report, -700);
  assert.equal(soldes['2026-2027'].restant, 300);
});
