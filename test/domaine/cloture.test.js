import test from 'node:test';
import assert from 'node:assert/strict';
import { preparerCloture, construireAnnee } from '../../src/domaine/cloture.js';
import { TAUX_DEFAUT } from '../../src/domaine/repartition.js';

const prof = (_id, nom, prenom, actif = true) => ({ _id, nom, prenom, actif });
const dot = (annee, part1, reportActif = false, elevesTranche1 = null) => ({ annee, part1, part2: 0, reportActif, elevesTranche1, elevesTranche2: null });
const dep = (annee, montant) => ({ annee, montant });

const professeurs = [prof('p1', 'Martin', 'Alice'), prof('p2', 'Durand', 'Paul', false), prof('p3', 'Bernard', 'Zoé')];

test('preparerCloture ne propose que les professeurs actifs', () => {
  const { lignes } = preparerCloture({
    anneeSource: '2026', professeurs, dotationsParProfesseur: {}, depensesParProfesseur: {}, ficheSource: null,
  });
  assert.deepEqual(lignes.map((l) => l.professeurId), ['p1', 'p3']);
});

test('preparerCloture propose les effectifs de tranche 1 et les élèves de l’école de l’année source', () => {
  const resultat = preparerCloture({
    anneeSource: '2026',
    professeurs,
    dotationsParProfesseur: { p1: [dot('2025', 1000), dot('2026', 50000, true, 25)] },
    depensesParProfesseur: {},
    ficheSource: { _id: '2026', elevesEcole: 140 },
  });
  assert.equal(resultat.anneeCible, '2027');
  assert.equal(resultat.anneeSource, '2026');
  assert.equal(resultat.elevesEcolePropose, 140);
  assert.equal(resultat.lignes[0].elevesTranche1Propose, 25);
  assert.equal(resultat.lignes[1].elevesTranche1Propose, null);
  assert.deepEqual(Object.keys(resultat.lignes[0]).sort(), ['elevesTranche1Propose', 'nom', 'prenom', 'professeurId', 'restant']);
});

test('preparerCloture sans fiche source propose des élèves vides', () => {
  const resultat = preparerCloture({ anneeSource: '2026', professeurs, dotationsParProfesseur: {}, depensesParProfesseur: {}, ficheSource: null });
  assert.equal(resultat.elevesEcolePropose, null);
});

test('preparerCloture expose le restant réel de chaque professeur', () => {
  const { lignes } = preparerCloture({
    anneeSource: '2026',
    professeurs,
    dotationsParProfesseur: { p1: [dot('2025', 50000), dot('2026', 50000, true)] },
    depensesParProfesseur: { p1: [dep('2025', 45770), dep('2026', 10000)] },
    ficheSource: null,
  });
  assert.equal(lignes[0].restant, 44230);
  assert.equal(lignes[1].restant, 0);
});

const maintenant = new Date('2026-12-15T10:00:00Z');
const base = {
  anneeCible: '2027',
  elevesEcole: 140,
  montantAlloueForce: null,
  ficheExistante: null,
  dotationsExistantes: [],
  ficheSource: null,
  maintenant,
};
const choixReference = [['a', 25], ['b', 25], ['c', 25], ['d', 25], ['e', 40]].map(([professeurId, elevesTranche1]) => ({ professeurId, elevesTranche1, reportActif: professeurId === 'a' }));

test('construireAnnee rend la fiche et une dotation par choix', () => {
  const { fiche, dotations } = construireAnnee({ ...base, choix: choixReference });
  assert.deepEqual(fiche, { _id: '2027', elevesEcole: 140, montantAlloueForce: null, ...TAUX_DEFAUT, modifications: [], creeLe: maintenant });
  assert.equal(dotations.length, 5);
  assert.deepEqual(dotations[0], {
    professeurId: 'a', annee: '2027', elevesTranche1: 25, elevesTranche2: null, reportActif: true, modifications: [], creeLe: maintenant,
  });
  assert.ok(dotations.every((d) => d.elevesTranche2 === null));
});

test('construireAnnee recopie les taux de l’année source', () => {
  const ficheSource = { _id: '2026', elevesEcole: 130, montantAlloueForce: null, tauxParEleve: 5500, tauxAdministratif: 1300, partTranche1: 70 };
  const { fiche } = construireAnnee({ ...base, choix: [], ficheSource });
  assert.deepEqual([fiche.tauxParEleve, fiche.tauxAdministratif, fiche.partTranche1], [5500, 1300, 70]);
});

test('construireAnnee refuse une année cible qui a déjà une fiche ou des dotations', () => {
  assert.throws(() => construireAnnee({ ...base, choix: [], ficheExistante: { _id: '2027' } }), { statut: 409 });
  assert.throws(() => construireAnnee({ ...base, choix: [], dotationsExistantes: [{ annee: '2027' }] }), { statut: 409 });
});

test('construireAnnee refuse un effectif négatif ou non entier, et des élèves de l’école invalides', () => {
  for (const elevesTranche1 of [-1, 2.5, '25', NaN]) {
    assert.throws(() => construireAnnee({ ...base, choix: [{ professeurId: 'a', elevesTranche1, reportActif: false }] }), { statut: 400 }, String(elevesTranche1));
  }
  for (const elevesEcole of [-1, 2.5, '140', null]) {
    assert.throws(() => construireAnnee({ ...base, elevesEcole, choix: [] }), { statut: 400 }, String(elevesEcole));
  }
});

test('construireAnnee accepte un effectif vide', () => {
  const { dotations } = construireAnnee({ ...base, choix: [{ professeurId: 'a', elevesTranche1: null, reportActif: false }] });
  assert.equal(dotations[0].elevesTranche1, null);
});

test('construireAnnee refuse un montant alloué forcé sous l’administratif', () => {
  assert.throws(() => construireAnnee({ ...base, montantAlloueForce: 100000, choix: [] }), { statut: 400 });
});

test('construireAnnee refuse un professeurId absent ou dupliqué, et un report non booléen', () => {
  for (const choix of [
    [{ elevesTranche1: 1, reportActif: false }],
    [{ professeurId: 'a', elevesTranche1: 1, reportActif: false }, { professeurId: 'a', elevesTranche1: 2, reportActif: true }],
    [{ professeurId: 'a', elevesTranche1: 1, reportActif: 'oui' }],
  ]) {
    assert.throws(() => construireAnnee({ ...base, choix }), { statut: 400 });
  }
});
