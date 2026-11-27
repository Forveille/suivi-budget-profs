import test from 'node:test';
import assert from 'node:assert/strict';
import { preparerCloture, construireDotations } from '../../src/domaine/cloture.js';

const prof = (_id, nom, prenom, actif = true) => ({ _id, nom, prenom, actif });
const dot = (anneeScolaire, montantInitial, reportActif = false) => ({ anneeScolaire, montantInitial, reportActif });
const dep = (anneeScolaire, montant) => ({ anneeScolaire, montant });

const professeurs = [prof('p1', 'Martin', 'Alice'), prof('p2', 'Durand', 'Paul', false), prof('p3', 'Bernard', 'Zoé')];

test('preparerCloture ne propose que les professeurs actifs', () => {
  const { lignes } = preparerCloture({
    anneeSource: '2026-2027', professeurs, dotationsParProfesseur: {}, depensesParProfesseur: {},
  });
  assert.deepEqual(lignes.map((l) => l.professeurId), ['p1', 'p3']);
});

test('preparerCloture pré-remplit le montant avec le montantInitial de l’année source', () => {
  const resultat = preparerCloture({
    anneeSource: '2026-2027',
    professeurs,
    dotationsParProfesseur: { p1: [dot('2025-2026', 1000), dot('2026-2027', 50000, true)] },
    depensesParProfesseur: {},
  });
  assert.equal(resultat.anneeCible, '2027-2028');
  assert.equal(resultat.anneeSource, '2026-2027');
  assert.equal(resultat.lignes[0].montantPropose, 50000);
  assert.equal(resultat.lignes[1].montantPropose, 0);
  assert.deepEqual(Object.keys(resultat.lignes[0]).sort(), ['montantPropose', 'nom', 'prenom', 'professeurId', 'restant']);
  assert.equal(resultat.lignes[0].nom, 'Martin');
  assert.equal(resultat.lignes[0].prenom, 'Alice');
});

test('preparerCloture expose le restant réel de chaque professeur', () => {
  const { lignes } = preparerCloture({
    anneeSource: '2026-2027',
    professeurs,
    dotationsParProfesseur: { p1: [dot('2025-2026', 50000), dot('2026-2027', 50000, true)] },
    depensesParProfesseur: { p1: [dep('2025-2026', 45770), dep('2026-2027', 10000)] },
  });
  assert.equal(lignes[0].restant, 44230);
  assert.equal(lignes[1].restant, 0);
});

const maintenant = new Date('2027-07-01T10:00:00Z');

test('construireDotations rend une dotation par choix sur l’année cible', () => {
  const dotations = construireDotations({
    anneeCible: '2027-2028',
    choix: [
      { professeurId: 'p1', montantInitial: 50000, reportActif: true },
      { professeurId: 'p3', montantInitial: 40000, reportActif: false },
    ],
    dotationsExistantes: [],
    maintenant,
  });
  assert.deepEqual(dotations, [
    { professeurId: 'p1', anneeScolaire: '2027-2028', montantInitial: 50000, reportActif: true, modifications: [], creeLe: maintenant },
    { professeurId: 'p3', anneeScolaire: '2027-2028', montantInitial: 40000, reportActif: false, modifications: [], creeLe: maintenant },
  ]);
});

test('construireDotations refuse une année cible qui a déjà des dotations', () => {
  assert.throws(
    () => construireDotations({
      anneeCible: '2027-2028',
      choix: [{ professeurId: 'p1', montantInitial: 100, reportActif: false }],
      dotationsExistantes: [dot('2027-2028', 100)],
    }),
    { statut: 409 },
  );
});

test('construireDotations refuse un montant négatif ou non entier', () => {
  for (const montantInitial of [-1, 10.5, '100', NaN]) {
    assert.throws(
      () => construireDotations({
        anneeCible: '2027-2028',
        choix: [{ professeurId: 'p1', montantInitial, reportActif: false }],
        dotationsExistantes: [],
      }),
      { statut: 400 },
      `montant ${String(montantInitial)}`,
    );
  }
});

test('construireDotations refuse un professeurId absent ou dupliqué', () => {
  for (const choix of [
    [{ montantInitial: 100, reportActif: false }],
    [{ professeurId: 'p1', montantInitial: 100, reportActif: false }, { professeurId: 'p1', montantInitial: 200, reportActif: true }],
  ]) {
    assert.throws(() => construireDotations({ anneeCible: '2027-2028', choix, dotationsExistantes: [] }), { statut: 400 });
  }
});

test('construireDotations accepte un montant nul', () => {
  const [dotation] = construireDotations({
    anneeCible: '2027-2028',
    choix: [{ professeurId: 'p1', montantInitial: 0, reportActif: true }],
    dotationsExistantes: [],
  });
  assert.equal(dotation.montantInitial, 0);
  assert.equal(dotation.reportActif, true);
});

test('construireDotations refuse un reportActif non booléen', () => {
  for (const reportActif of ['0', 1, undefined]) {
    assert.throws(
      () => construireDotations({
        anneeCible: '2027-2028',
        choix: [{ professeurId: 'p1', montantInitial: 100, reportActif }],
        dotationsExistantes: [],
      }),
      { statut: 400 },
    );
  }
});
