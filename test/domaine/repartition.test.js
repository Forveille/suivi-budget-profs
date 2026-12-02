import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TAUX_DEFAUT, budgetExtraScolaire, calculerRepartition, partagerAuProrata, tauxDe } from '../../src/domaine/repartition.js';

const fiche = (elevesEcole, montantAlloueForce = null) => ({ _id: '2027', elevesEcole, montantAlloueForce, ...TAUX_DEFAUT });
const dot = (professeurId, elevesTranche1, elevesTranche2 = null) => ({ professeurId, elevesTranche1, elevesTranche2 });
const ordre = ['a', 'b', 'c', 'd', 'e'];
const parts = (repartition, cle) => ordre.map((id) => repartition.parts.get(id)?.[cle]);

test('exemple de référence : tranche 1', () => {
  const r = calculerRepartition(fiche(140), [dot('a', 25), dot('b', 25), dot('c', 25), dot('d', 25), dot('e', 40)], ordre);
  assert.equal(r.complete, true);
  assert.equal(r.montantCalcule, 735000);
  assert.equal(r.montantAlloue, 735000);
  assert.equal(r.administratif, 175000);
  assert.equal(r.aPartager, 560000);
  assert.equal(r.enveloppe1, 420000);
  assert.equal(r.enveloppe2, 140000);
  assert.equal(r.elevesTranche1Total, 140);
  assert.deepEqual(parts(r, 'part1'), [75000, 75000, 75000, 75000, 120000]);
  assert.deepEqual(parts(r, 'part2'), [0, 0, 0, 0, 0]);
  assert.equal(r.tranche2Repartie, false);
});

test('exemple de référence : tranche 2, partage exact au plus fort reste', () => {
  const r = calculerRepartition(fiche(140), [dot('a', 25, 23), dot('b', 25, 27), dot('c', 25, 29), dot('d', 25, 25), dot('e', 40, 40)], ordre);
  assert.deepEqual(parts(r, 'part2'), [22361, 26250, 28194, 24306, 38889]);
  assert.equal(parts(r, 'part2').reduce((a, b) => a + b, 0), 140000);
  assert.equal(r.elevesTranche2Total, 144);
  assert.equal(r.tranche2Repartie, true);
});

test('montant alloué forcé : l’administratif reste élèves × 12,50', () => {
  const r = calculerRepartition(fiche(140, 750000), [], ordre);
  assert.equal(r.montantCalcule, 735000);
  assert.equal(r.montantAlloue, 750000);
  assert.equal(r.aPartager, 575000);
  assert.equal(r.enveloppe1, 431250);
  assert.equal(r.enveloppe2, 143750);
});

test('l’enveloppe 1 s’arrondit au centime, moitié vers le haut ; la 2 prend le complément', () => {
  const r = calculerRepartition(fiche(0, 100001), [], ordre);
  assert.equal(r.enveloppe1, 75001);
  assert.equal(r.enveloppe2, 25000);
});

test('égalité de reste : l’ordre donné départage', () => {
  const resultat = partagerAuProrata(100, [{ cle: 'x', poids: 1 }, { cle: 'y', poids: 1 }, { cle: 'z', poids: 1 }]);
  assert.deepEqual([...resultat.entries()], [['x', 34], ['y', 33], ['z', 33]]);
});

test('aucun effectif : toutes les parts valent 0', () => {
  assert.deepEqual([...partagerAuProrata(100, [{ cle: 'x', poids: 0 }]).entries()], [['x', 0]]);
});

test('un effectif vide compte pour 0 et un professeur hors de l’ordre passe à la fin', () => {
  const r = calculerRepartition(fiche(140), [dot('z', 10), dot('a', null), dot('b', 10)], ['a', 'b']);
  assert.equal(r.parts.get('a').part1, 0);
  assert.equal(r.parts.get('b').part1, 210000);
  assert.equal(r.parts.get('z').part1, 210000);
  assert.deepEqual([...r.parts.keys()], ['a', 'b', 'z']);
});

test('fiche absente ou sans élèves : incomplète, montants null, parts à 0', () => {
  for (const f of [null, fiche(null)]) {
    const r = calculerRepartition(f, [dot('a', 25, 23)], ordre);
    assert.equal(r.complete, false);
    for (const champ of ['montantCalcule', 'montantAlloue', 'administratif', 'aPartager', 'enveloppe1', 'enveloppe2']) assert.equal(r[champ], null, champ);
    assert.deepEqual(r.parts.get('a'), { part1: 0, part2: 0 });
  }
});

test('montant forcé sous l’administratif : refus', () => {
  assert.throws(
    () => calculerRepartition(fiche(140, 100000), [], ordre),
    (e) => e.statut === 400 && /ne couvre pas la part de l’école \(1 750,00 €\)/.test(e.message) && e.details.champ === 'montantAlloueForce',
  );
});

test('le reste d’un professeur parti (sa tranche 1 − ses dépenses) s’ajoute à l’enveloppe 2 et se partage entre les autres', () => {
  const sortant = { ...dot('e', 40, null), parti: true, depense: 105000 };
  const r = calculerRepartition(fiche(140), [dot('a', 25, 23), dot('b', 25, 27), dot('c', 25, 29), dot('d', 25, 25), sortant], ordre);
  assert.equal(r.enveloppe2, 140000, 'les 25 % ne changent pas');
  assert.equal(r.reverse, 15000);
  assert.equal(r.enveloppe2Totale, 155000);
  assert.deepEqual(r.reversements, [{ professeurId: 'e', montant: 15000 }]);
  assert.equal(parts(r, 'part2').reduce((a, b) => a + b, 0), 155000, 'au centime près');
  assert.equal(r.parts.get('e').part2, 0);
  assert.equal(r.parts.get('e').part1, 120000, 'sa tranche 1 ne bouge pas');
});

test('le reste reversé suit les effectifs de tranche 1 saisis après le départ', () => {
  const sortant = { ...dot('e', 40, null), parti: true, depense: 0 };
  const avant = calculerRepartition(fiche(140), [dot('a', 25, 25), dot('b', 25, 25), dot('c', 25, 25), dot('d', 25, 25), sortant], ordre);
  assert.equal(avant.reverse, 120000);
  const apres = calculerRepartition(fiche(140), [dot('a', 50, 25), dot('b', 25, 25), dot('c', 25, 25), dot('d', 25, 25), sortant], ordre);
  assert.equal(apres.reverse, apres.parts.get('e').part1, 'toute sa tranche 1, recalculée');
  assert.equal(apres.enveloppe2Totale, 140000 + apres.parts.get('e').part1);
});

test('un professeur parti en dépassement ne reverse rien ; un professeur présent jamais', () => {
  const r = calculerRepartition(fiche(140), [{ ...dot('a', 25, null), parti: true, depense: 300000 }, { ...dot('b', 25, 25), depense: 0 }], ordre);
  assert.equal(r.reverse, 0);
  assert.deepEqual(r.reversements, []);
  assert.equal(r.enveloppe2Totale, 140000);
});

test('sans reversement, l’enveloppe 2 totale vaut les 25 % ; fiche incomplète : rien à reverser, null', () => {
  const r = calculerRepartition(fiche(140), [dot('a', 25, 23)], ordre);
  assert.equal(r.reverse, 0);
  assert.equal(r.enveloppe2Totale, 140000);
  assert.deepEqual(r.reversements, []);
  const vide = calculerRepartition(null, [{ ...dot('a', 25), parti: true, depense: 0 }], ordre);
  assert.equal(vide.reverse, 0);
  assert.equal(vide.enveloppe2Totale, null);
});

test('budgetExtraScolaire : élèves de l’école × 42,50 €, à part du montant alloué', () => {
  assert.equal(TAUX_DEFAUT.tauxExtraScolaire, 4250);
  assert.equal(budgetExtraScolaire(fiche(140)), 595000);
  assert.equal(budgetExtraScolaire(fiche(140, 800000)), 595000, 'le montant forcé n’y change rien');
  assert.equal(budgetExtraScolaire({ ...fiche(140), tauxExtraScolaire: 5000 }), 700000);
  const { tauxExtraScolaire, ...ancienne } = fiche(140);
  assert.equal(budgetExtraScolaire(ancienne), 595000, 'une fiche d’avant ce taux vaut 42,50 €');
  assert.equal(budgetExtraScolaire(fiche(null)), null);
  assert.equal(budgetExtraScolaire(null), null);
});

test('tauxDe : les quatre taux d’une fiche, 42,50 € d’extra-scolaire si elle n’en a pas, les défauts sans fiche', () => {
  assert.deepEqual(tauxDe({ tauxParEleve: 6000, tauxAdministratif: 1000, partTranche1: 80, elevesEcole: 3 }), { tauxParEleve: 6000, tauxAdministratif: 1000, partTranche1: 80, tauxExtraScolaire: 4250 });
  assert.equal(tauxDe({ ...TAUX_DEFAUT, tauxExtraScolaire: 5000 }).tauxExtraScolaire, 5000);
  assert.deepEqual(tauxDe(null), { ...TAUX_DEFAUT });
});
