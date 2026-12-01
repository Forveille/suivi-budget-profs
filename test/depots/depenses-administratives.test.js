import { describe, it, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { avantChaque, apresTout } from '../aide/base.js';
import { creerDepotDepensesAdministratives } from '../../src/depots/depenses-administratives.js';

let db;
beforeEach(async () => {
  db = await avantChaque();
});
after(apresTout);

describe('dépôt des dépenses administratives', () => {
  const depense = (annee, libelle, montant) => ({ annee, date: `${annee}-01-15`, libelle, montant, document: null });

  it('should lister les dépenses d’une année seulement, dans l’ordre de création', async () => {
    const depot = creerDepotDepensesAdministratives(db);
    const papier = await depot.creer(depense('2026', 'Papier', 15240));
    await depot.creer(depense('2027', 'Crayons', 1000));
    const livrets = await depot.creer(depense('2026', 'Livrets', 8520));
    assert.deepEqual((await depot.lister({ annee: '2026' })).map((d) => d.libelle), ['Papier', 'Livrets']);
    assert.equal((await depot.lister()).length, 3);
    assert.equal((await depot.parId(papier._id)).montant, 15240);

    assert.equal((await depot.modifier(livrets._id, { montant: 9000 })).montant, 9000);
    await depot.supprimer(papier._id);
    assert.equal(await depot.parId(papier._id), null);
    assert.equal(await db.collection('depenses').countDocuments(), 0, 'jamais dans les dépenses des professeurs');
  });
});
