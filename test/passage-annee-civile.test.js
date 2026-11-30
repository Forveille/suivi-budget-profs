import { describe, it, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { avantChaque, apresTout } from './aide/base.js';
import { creerDossierTemporaire, supprimerDossierTemporaire } from './aide/multipart.js';
import { passerEnAnneeCivile } from '../scripts/passage-annee-civile.js';

describe('passage à l’année civile', () => {
  let db;
  let dossier;

  beforeEach(async () => {
    db = await avantChaque();
    dossier = await creerDossierTemporaire();
    await db.collection('professeurs').insertOne({ _id: 'p1', nom: 'Durand', prenom: 'Anne', actif: true });
    await db.collection('comptes').insertOne({ _id: 'c1', identifiant: 'anne.durand', role: 'professeur', professeurId: 'p1', actif: true });
    await db.collection('dotations').insertOne({ professeurId: 'p1', anneeScolaire: '2026-2027', montantInitial: 7500, reportActif: false });
    await db.collection('depenses').insertOne({ professeurId: 'p1', anneeScolaire: '2026-2027', date: '2026-11-28', montant: 500 });
    await db.collection('annees').insertOne({ _id: '2025', elevesEcole: 1 });
    await db.collection('parametres').insertOne({ _id: 'config', anneeScolaireCourante: '2027-2028' });
    await mkdir(path.join(dossier, 'documents', '2026-2027'), { recursive: true });
    await writeFile(path.join(dossier, 'documents', '2026-2027', 'facture.png'), 'essai');
  });
  after(async () => {
    await apresTout();
    await supprimerDossierTemporaire(dossier);
  });

  const passer = (options = {}) => passerEnAnneeCivile({
    db,
    racineProjet: dossier,
    dossierDocuments: './documents',
    annee: '2026',
    confirmer: async () => true,
    maintenant: new Date(2026, 11, 1, 9, 30, 0),
    ...options,
  });

  it('garde professeurs et comptes, vide dotations, dépenses et fiches, et pose l’année courante', async () => {
    await passer();
    assert.equal(await db.collection('professeurs').countDocuments(), 1);
    assert.equal(await db.collection('comptes').countDocuments(), 1);
    for (const nom of ['dotations', 'depenses', 'annees']) assert.equal(await db.collection(nom).countDocuments(), 0, nom);
    assert.deepEqual(await db.collection('parametres').findOne({ _id: 'config' }), { _id: 'config', anneeCourante: '2026' });
  });

  it('déplace les justificatifs dans un dossier voisin horodaté, sans rien détruire', async () => {
    const { dossierRemplace } = await passer();
    assert.equal(dossierRemplace, path.join(dossier, 'documents-remplaces-20261201-093000'));
    assert.equal(await readFile(path.join(dossierRemplace, '2026-2027', 'facture.png'), 'utf8'), 'essai');
    assert.deepEqual(await readdir(path.join(dossier, 'documents')), []);
  });

  it('passe même quand un professeur a deux anciennes dotations, et pose ensuite les nouveaux index', async () => {
    // L'état réel : l'ancien index, et deux dotations d'un même professeur sans champ « annee ».
    await db.collection('dotations').dropIndex('professeurId_1_annee_1');
    await db.collection('dotations').createIndex({ professeurId: 1, anneeScolaire: 1 }, { unique: true });
    await db.collection('dotations').insertOne({ professeurId: 'p1', anneeScolaire: '2027-2028', montantInitial: 7500, reportActif: false });
    await passer();
    const noms = (await db.collection('dotations').indexes()).map((index) => index.name);
    assert.ok(noms.includes('professeurId_1_annee_1'), noms.join(', '));
    assert.ok(!noms.some((nom) => nom.includes('anneeScolaire')), noms.join(', '));
  });

  it('refuse une année mal formée et ne touche à rien sans confirmation', async () => {
    await assert.rejects(passer({ annee: '2026-2027' }), /année/i);
    await assert.rejects(passer({ confirmer: async () => false }), /annulé/i);
    assert.equal(await db.collection('dotations').countDocuments(), 1);
    assert.equal(await readFile(path.join(dossier, 'documents', '2026-2027', 'facture.png'), 'utf8'), 'essai');
  });
});
