import test from 'node:test';
import assert from 'node:assert/strict';
import { calculerSoldes, enrichirDotations, restantPour } from '../../src/domaine/soldes.js';
import { TAUX_DEFAUT } from '../../src/domaine/repartition.js';

const dot = (annee, part1, reportActif = false, part2 = 0) => ({ annee, part1, part2, reportActif });
const dep = (annee, montant) => ({ annee, montant });

test('restant = dotation - dépenses, sans report', () => {
  const soldes = calculerSoldes([dot('2026', 50000)], [dep('2026', 30000), dep('2026', 4890)]);
  assert.deepEqual(soldes['2026'], {
    annee: '2026', tranche1: 50000, tranche2: 0, report: 0, dotation: 50000, depense: 34890, reverse: 0, restant: 15110,
  });
});

test('un report actif prend le restant réel de l’année précédente', () => {
  const dotations = [dot('2025', 50000), dot('2026', 50000, true)];
  const soldes = calculerSoldes(dotations, [dep('2025', 45770)]);
  assert.equal(soldes['2025'].restant, 4230);
  assert.deepEqual(soldes['2026'], {
    annee: '2026', tranche1: 50000, tranche2: 0, report: 4230, dotation: 54230, depense: 0, reverse: 0, restant: 54230,
  });
});

test('un report inactif ignore le restant de l’année précédente', () => {
  const dotations = [dot('2025', 50000), dot('2026', 50000, false)];
  const soldes = calculerSoldes(dotations, [dep('2025', 45770)]);
  assert.equal(soldes['2026'].report, 0);
  assert.equal(soldes['2026'].dotation, 50000);
});

test('les reports s’enchaînent sur trois années', () => {
  const dotations = [dot('2024', 1000), dot('2025', 1000, true), dot('2026', 1000, true)];
  const soldes = calculerSoldes(dotations, [dep('2024', 400), dep('2025', 500)]);
  assert.equal(soldes['2024'].restant, 600);
  assert.equal(soldes['2025'].restant, 1100);
  assert.equal(soldes['2026'].report, 1100);
  assert.equal(soldes['2026'].restant, 2100);
});

test('corriger une année passée réajuste les années suivantes', () => {
  const dotations = [dot('2025', 1000), dot('2026', 1000, true)];
  assert.equal(restantPour(dotations, [dep('2025', 400)], '2026'), 1600);
  assert.equal(restantPour(dotations, [dep('2025', 300)], '2026'), 1700);
});

test('un report en chaîne est coupé par une année à report inactif', () => {
  const dotations = [dot('2024', 1000), dot('2025', 1000, false), dot('2026', 1000, true)];
  const soldes = calculerSoldes(dotations, []);
  assert.equal(soldes['2026'].report, 1000);
  assert.equal(soldes['2026'].restant, 2000);
});

test('un restant négatif se reporte et ampute la dotation suivante', () => {
  const dotations = [dot('2025', 50000), dot('2026', 50000, true)];
  const soldes = calculerSoldes(dotations, [dep('2025', 51200)]);
  assert.equal(soldes['2025'].restant, -1200);
  assert.equal(soldes['2026'].report, -1200);
  assert.equal(soldes['2026'].dotation, 48800);
});

test('reportActif sans dotation l’année précédente donne un report nul', () => {
  const soldes = calculerSoldes([dot('2026', 50000, true)], [dep('2025', 100)]);
  assert.equal(soldes['2026'].report, 0);
  assert.equal(soldes['2026'].dotation, 50000);
});

test('une année sans dotation mais avec des dépenses donne une dotation nulle et un restant négatif', () => {
  const soldes = calculerSoldes([], [dep('2026', 700)]);
  assert.deepEqual(soldes['2026'], {
    annee: '2026', tranche1: 0, tranche2: 0, report: 0, dotation: 0, depense: 700, reverse: 0, restant: -700,
  });
});

test('calculerSoldes rend une entrée par année connue de l’une ou l’autre liste', () => {
  const soldes = calculerSoldes([dot('2025', 100)], [dep('2026', 10), dep('2026', 5)]);
  assert.deepEqual(Object.keys(soldes).sort(), ['2025', '2026']);
});

test('restantPour rend 0 pour une année inconnue', () => {
  assert.equal(restantPour([], [], '2026'), 0);
});

test('une longue chaîne valide n’est jamais tronquée, quelle que soit sa longueur', () => {
  const dotations = [];
  for (let a = 1950; a < 2026; a++) dotations.push(dot(String(a), 100, true));
  assert.equal(restantPour(dotations, [], '2025'), 76 * 100);
  assert.equal(restantPour(dotations, [], '1975'), 26 * 100);
});

test('une année malformée qui se désigne elle-même comme précédente ne boucle pas', () => {
  const soldes = calculerSoldes([dot('NaN', 100, true)], []);
  assert.equal(soldes['NaN'].restant, 100 * 51);
});

test('un report négatif cascade sur deux niveaux', () => {
  const dotations = [dot('2024', 1000), dot('2025', 1000, true), dot('2026', 1000, true)];
  const soldes = calculerSoldes(dotations, [dep('2024', 1500), dep('2025', 1200)]);
  assert.equal(soldes['2024'].restant, -500);
  assert.equal(soldes['2025'].restant, -700); // 1000 - 500 - 1200
  assert.equal(soldes['2026'].report, -700);
  assert.equal(soldes['2026'].restant, 300);
});

test('une seule enveloppe : les deux tranches s’additionnent', () => {
  const soldes = calculerSoldes([dot('2027', 75000, false, 22361)], [dep('2027', 50000)]);
  assert.deepEqual(soldes['2027'], {
    annee: '2027', tranche1: 75000, tranche2: 22361, report: 0, dotation: 97361, depense: 50000, reverse: 0, restant: 47361,
  });
});

test('enrichirDotations ajoute à chaque dotation ses parts calculées', () => {
  const fiches = [{ _id: '2027', elevesEcole: 140, montantAlloueForce: null, ...TAUX_DEFAUT }];
  const dotations = [
    { professeurId: 'a', annee: '2027', elevesTranche1: 100, elevesTranche2: null, reportActif: false },
    { professeurId: 'b', annee: '2027', elevesTranche1: 40, elevesTranche2: 40, reportActif: false },
  ];
  const { dotations: enrichies, repartitions } = enrichirDotations(fiches, dotations, ['a', 'b']);
  assert.deepEqual(enrichies.map((d) => [d.professeurId, d.part1, d.part2]), [['a', 300000, 0], ['b', 120000, 140000]]);
  assert.equal(repartitions.get('2027').enveloppe1, 420000);
});

test('enrichirDotations : une année sans fiche donne des parts à 0', () => {
  const { dotations, repartitions } = enrichirDotations([], [{ professeurId: 'a', annee: '2026', elevesTranche1: 25, elevesTranche2: null, reportActif: false }], ['a']);
  assert.deepEqual([dotations[0].part1, dotations[0].part2], [0, 0]);
  assert.equal(repartitions.get('2026').complete, false);
});

test('le montant reversé à la tranche 2 sort du restant, et le report suivant n’en garde rien', () => {
  const dotations = [{ ...dot('2026', 75000), reverse: 15000 }, dot('2027', 0, true)];
  const soldes = calculerSoldes(dotations, [dep('2026', 60000)]);
  assert.equal(soldes['2026'].reverse, 15000);
  assert.equal(soldes['2026'].dotation, 75000);
  assert.equal(soldes['2026'].restant, 0);
  assert.equal(soldes['2027'].report, 0);
});

test('une dépense arrivée après le reversement met le professeur parti en négatif', () => {
  const soldes = calculerSoldes([{ ...dot('2026', 75000), reverse: 15000 }], [dep('2026', 60000), dep('2026', 2000)]);
  assert.equal(soldes['2026'].restant, -2000);
});
