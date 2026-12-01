import test from 'node:test';
import assert from 'node:assert/strict';
import { calculerSoldes, enrichirDotations, restantPour } from '../../src/domaine/soldes.js';
import { TAUX_DEFAUT } from '../../src/domaine/repartition.js';

const dot = (annee, part1, part2 = 0) => ({ annee, part1, part2 });
const dep = (annee, montant) => ({ annee, montant });

test('restant = dotation - dépenses', () => {
  const soldes = calculerSoldes([dot('2026', 50000)], [dep('2026', 30000), dep('2026', 4890)]);
  assert.deepEqual(soldes['2026'], {
    annee: '2026', tranche1: 50000, tranche2: 0, dotation: 50000, depense: 34890, reverse: 0, restant: 15110,
  });
});

test('une année sans dotation mais avec des dépenses donne une dotation nulle et un restant négatif', () => {
  const soldes = calculerSoldes([], [dep('2026', 700)]);
  assert.deepEqual(soldes['2026'], {
    annee: '2026', tranche1: 0, tranche2: 0, dotation: 0, depense: 700, reverse: 0, restant: -700,
  });
});

test('calculerSoldes rend une entrée par année connue de l’une ou l’autre liste', () => {
  const soldes = calculerSoldes([dot('2025', 100)], [dep('2026', 10), dep('2026', 5)]);
  assert.deepEqual(Object.keys(soldes).sort(), ['2025', '2026']);
});

test('restantPour rend 0 pour une année inconnue', () => {
  assert.equal(restantPour([], [], '2026'), 0);
});

test('une seule enveloppe : les deux tranches s’additionnent', () => {
  const soldes = calculerSoldes([dot('2027', 75000, 22361)], [dep('2027', 50000)]);
  assert.deepEqual(soldes['2027'], {
    annee: '2027', tranche1: 75000, tranche2: 22361, dotation: 97361, depense: 50000, reverse: 0, restant: 47361,
  });
});

test('enrichirDotations ajoute à chaque dotation ses parts calculées', () => {
  const fiches = [{ _id: '2027', elevesEcole: 140, montantAlloueForce: null, ...TAUX_DEFAUT }];
  const dotations = [
    { professeurId: 'a', annee: '2027', elevesTranche1: 100, elevesTranche2: null },
    { professeurId: 'b', annee: '2027', elevesTranche1: 40, elevesTranche2: 40 },
  ];
  const { dotations: enrichies, repartitions } = enrichirDotations(fiches, dotations, ['a', 'b']);
  assert.deepEqual(enrichies.map((d) => [d.professeurId, d.part1, d.part2]), [['a', 300000, 0], ['b', 120000, 140000]]);
  assert.equal(repartitions.get('2027').enveloppe1, 420000);
});

test('enrichirDotations : une année sans fiche donne des parts à 0', () => {
  const { dotations, repartitions } = enrichirDotations([], [{ professeurId: 'a', annee: '2026', elevesTranche1: 25, elevesTranche2: null }], ['a']);
  assert.deepEqual([dotations[0].part1, dotations[0].part2], [0, 0]);
  assert.equal(repartitions.get('2026').complete, false);
});

test('le montant reversé à la tranche 2 sort de la dotation : le professeur parti ne garde que le reste', () => {
  const dotations = [{ ...dot('2026', 75000), reverse: 15000 }];
  const soldes = calculerSoldes(dotations, [dep('2026', 60000)]);
  assert.deepEqual(soldes['2026'], { annee: '2026', tranche1: 75000, tranche2: 0, dotation: 60000, depense: 60000, reverse: 15000, restant: 0 });
});

test('enrichirDotations : la dotation d’un professeur parti porte son reste reversé, calculé avec ses dépenses de l’année', () => {
  const fiches = [{ _id: '2026', elevesEcole: 140, montantAlloueForce: null, ...TAUX_DEFAUT }];
  const brutes = [
    { professeurId: 'a', annee: '2026', elevesTranche1: 100, elevesTranche2: 100 },
    { professeurId: 'e', annee: '2026', elevesTranche1: 40, elevesTranche2: null, parti: true },
    { professeurId: 'e', annee: '2025', elevesTranche1: 40, elevesTranche2: 40 },
  ];
  const depenses = [{ professeurId: 'e', annee: '2026', montant: 60000 }, { professeurId: 'e', annee: '2025', montant: 1000 }, { professeurId: 'a', annee: '2026', montant: 5000 }];
  const { dotations, repartitions } = enrichirDotations(fiches, brutes, ['a', 'e'], depenses);
  const e2026 = dotations.find((d) => d.professeurId === 'e' && d.annee === '2026');
  assert.equal(e2026.part1, 120000);
  assert.equal(e2026.reverse, 60000);
  assert.equal(dotations.find((d) => d.professeurId === 'a').reverse, 0);
  assert.equal(repartitions.get('2026').enveloppe2Totale, 200000);
  const soldes = calculerSoldes(dotations.filter((d) => d.professeurId === 'e'), depenses.filter((d) => d.professeurId === 'e'));
  assert.deepEqual(soldes['2026'], { annee: '2026', tranche1: 120000, tranche2: 0, dotation: 60000, depense: 60000, reverse: 60000, restant: 0 });
});

test('chaque année est indépendante : le restant d’une année ne passe jamais à la suivante', () => {
  const soldes = calculerSoldes([{ ...dot('2025', 50000), reportActif: true }, { ...dot('2026', 50000), reportActif: true }], [dep('2025', 45770), dep('2026', 1000)]);
  assert.equal(soldes['2025'].restant, 4230);
  assert.deepEqual(soldes['2026'], { annee: '2026', tranche1: 50000, tranche2: 0, dotation: 50000, depense: 1000, reverse: 0, restant: 49000 });
});
