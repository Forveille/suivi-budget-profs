import { describe, it, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { avantChaque, apresTout } from '../aide/base.js';
import { creerIndex } from '../../src/base.js';
import { creerDepotProfesseurs } from '../../src/depots/professeurs.js';
import { creerDepotComptes } from '../../src/depots/comptes.js';
import { creerDepotSessions } from '../../src/depots/sessions.js';
import { creerDepotDotations } from '../../src/depots/dotations.js';
import { creerDepotDepenses } from '../../src/depots/depenses.js';
import { creerDepotParametres } from '../../src/depots/parametres.js';
import { creerDepotAnnees } from '../../src/depots/annees.js';

let db;
beforeEach(async () => {
  db = await avantChaque();
});
after(apresTout);

const codeDuplication = (promesse) => assert.rejects(promesse, (e) => e.code === 11000);

describe('base', () => {
  it('should create indexes idempotently, including the TTL on sessions', async () => {
    await creerIndex(db);
    await creerIndex(db);
    const index = await db.collection('sessions').indexes();
    const ttl = index.find((i) => i.key.expireLe === 1);
    assert.equal(ttl?.expireAfterSeconds, 0);
  });

  it('should drop the legacy anneeScolaire indexes, which would reject a second dotation per teacher', async () => {
    await db.collection('dotations').createIndex({ professeurId: 1, anneeScolaire: 1 }, { unique: true });
    await db.collection('depenses').createIndex({ anneeScolaire: 1, professeurId: 1 });
    await creerIndex(db);
    const noms = [...await db.collection('dotations').indexes(), ...await db.collection('depenses').indexes()].map((i) => i.name);
    assert.ok(!noms.some((nom) => nom.includes('anneeScolaire')), noms.join(', '));
    await db.collection('dotations').insertMany([{ professeurId: 'p', annee: '2026' }, { professeurId: 'p', annee: '2027' }]);
  });

  it('should refuse old school-year dotations with a message that names the migration command', async () => {
    await db.collection('dotations').insertOne({ professeurId: 'p', anneeScolaire: '2026-2027', montantInitial: 7500 });
    await assert.rejects(creerIndex(db), /npm run passage-annee-civile/);
  });
});

describe('professeurs', () => {
  it('should create then read back a teacher with a string _id', async () => {
    const depot = creerDepotProfesseurs(db);
    const cree = await depot.creer({ nom: 'Durand', prenom: 'Anne' });
    assert.equal(typeof cree._id, 'string');
    const relu = await depot.parId(cree._id);
    assert.deepEqual(relu, cree);
    assert.equal(relu.nom, 'Durand');
    assert.equal(relu.actif, true);
  });

  it('should return null for an unknown or malformed id', async () => {
    const depot = creerDepotProfesseurs(db);
    assert.equal(await depot.parId('pas-un-id'), null);
    assert.equal(await depot.parId('aaaaaaaaaaaaaaaaaaaaaaaa'), null);
  });

  it('should exclude inactive teachers when actifsSeulement', async () => {
    const depot = creerDepotProfesseurs(db);
    await depot.creer({ nom: 'A', prenom: 'a' });
    const b = await depot.creer({ nom: 'B', prenom: 'b' });
    await depot.modifier(b._id, { actif: false });
    assert.equal((await depot.lister({ actifsSeulement: true })).length, 1);
    assert.equal((await depot.lister({})).length, 2);
  });

  it('should update fields and return the updated teacher', async () => {
    const depot = creerDepotProfesseurs(db);
    const p = await depot.creer({ nom: 'A', prenom: 'a' });
    const maj = await depot.modifier(p._id, { nom: 'Z' });
    assert.equal(maj.nom, 'Z');
    assert.equal((await depot.parId(p._id)).nom, 'Z');
  });
});

describe('harnais', () => {
  it('should work on a database whose name ends with -test', () => {
    assert.ok(db.databaseName.endsWith('-test'), `base inattendue : ${db.databaseName}`);
  });
});

describe('comptes', () => {
  const compte = (extra = {}) => ({ identifiant: 'Anne.Durand', role: 'professeur', professeurId: 'p1', ...extra });

  it('should store a normalised identifier and find it whatever the case', async () => {
    const depot = creerDepotComptes(db);
    const cree = await depot.creer(compte());
    assert.equal(cree.identifiant, 'anne.durand');
    assert.equal((await depot.parIdentifiant('  ANNE.durand '))._id, cree._id);
    assert.equal(await depot.parIdentifiant('inconnu'), null);
  });

  it('should find by id and by professeurId', async () => {
    const depot = creerDepotComptes(db);
    const cree = await depot.creer(compte());
    assert.equal((await depot.parId(cree._id)).identifiant, 'anne.durand');
    assert.equal(await depot.parId('xyz'), null);
    assert.equal((await depot.parProfesseurId('p1'))._id, cree._id);
    assert.equal(await depot.parProfesseurId('autre'), null);
  });

  it('should throw a duplicate key error for the same identifier', async () => {
    const depot = creerDepotComptes(db);
    await depot.creer(compte());
    await codeDuplication(depot.creer(compte({ identifiant: 'ANNE.DURAND', professeurId: 'p2' })));
  });

  it('should return null without querying for a non-string identifier or professeurId', async () => {
    const depot = creerDepotComptes(db);
    await depot.creer(compte({ professeurId: 'p1' }));
    assert.equal(await depot.parIdentifiant({ $ne: null }), null);
    assert.equal(await depot.parProfesseurId({ $ne: null }), null);
  });

  it('should update an account', async () => {
    const depot = creerDepotComptes(db);
    const cree = await depot.creer(compte());
    const maj = await depot.modifier(cree._id, { echecsConsecutifs: 3 });
    assert.equal(maj.echecsConsecutifs, 3);
  });

  it('should tell whether an administrator exists', async () => {
    const depot = creerDepotComptes(db);
    assert.equal(await depot.existeAdministrateur(), false);
    await depot.creer(compte({ identifiant: 'prof' }));
    assert.equal(await depot.existeAdministrateur(), false);
    await depot.creer({ identifiant: 'gest', role: 'administrateur' });
    assert.equal(await depot.existeAdministrateur(), true);
  });
});

describe('sessions', () => {
  it('should create a session expiring in the future with a random string id', async () => {
    const depot = creerDepotSessions(db);
    const maintenant = new Date('2026-01-01T10:00:00Z');
    const s = await depot.creer({ compteId: 'c1', role: 'professeur', professeurId: 'p1', dureeHeures: 8, maintenant });
    assert.match(s._id, /^[0-9a-f]{64}$/);
    assert.equal(s.expireLe.toISOString(), '2026-01-01T18:00:00.000Z');
    const reelle = await depot.creer({ compteId: 'c1', role: 'professeur', professeurId: 'p1', dureeHeures: 1 });
    assert.ok(reelle.expireLe > new Date());
    assert.notEqual(reelle._id, s._id);
    assert.equal((await depot.parId(s._id)).compteId, 'c1');
  });

  it('should return null for an unknown id', async () => {
    assert.equal(await creerDepotSessions(db).parId('inconnu'), null);
  });

  it('should return null for a non-string id instead of matching any session', async () => {
    const depot = creerDepotSessions(db);
    await depot.creer({ compteId: 'c1', role: 'professeur', dureeHeures: 1 });
    assert.equal(await depot.parId({ $ne: null }), null);
  });

  it('should return the same object on creation and re-read, professeurId null for an administrator', async () => {
    const depot = creerDepotSessions(db);
    const s = await depot.creer({ compteId: 'c1', role: 'administrateur', dureeHeures: 1 });
    assert.equal(s.professeurId, null);
    assert.deepEqual(await depot.parId(s._id), s);
  });

  it('should delete one session or all sessions of an account', async () => {
    const depot = creerDepotSessions(db);
    const a = await depot.creer({ compteId: 'c1', role: 'professeur', dureeHeures: 1 });
    const b = await depot.creer({ compteId: 'c1', role: 'professeur', dureeHeures: 1 });
    const c = await depot.creer({ compteId: 'c2', role: 'professeur', dureeHeures: 1 });
    await depot.supprimer(a._id);
    assert.equal(await depot.parId(a._id), null);
    await depot.supprimerParCompte('c1');
    assert.equal(await depot.parId(b._id), null);
    assert.ok(await depot.parId(c._id));
  });
});

describe('dotations', () => {
  const dotation = (extra = {}) => ({ professeurId: 'p1', annee: '2025', elevesTranche1: 25, elevesTranche2: null, reportActif: false, ...extra });

  it('should save and read by year, teacher, and teacher+year', async () => {
    const depot = creerDepotDotations(db);
    await depot.enregistrer(dotation());
    await depot.enregistrer(dotation({ annee: '2026' }));
    await depot.enregistrer(dotation({ professeurId: 'p2' }));
    assert.equal((await depot.listerParAnnee('2025')).length, 2);
    assert.equal((await depot.listerParProfesseur('p1')).length, 2);
    const une = await depot.parProfesseurEtAnnee('p1', '2025');
    assert.equal(une.elevesTranche1, 25);
    assert.equal(typeof une._id, 'string');
    assert.equal(await depot.parProfesseurEtAnnee('p1', '1999'), null);
  });

  it('should throw a duplicate key error for the same teacher and year', async () => {
    const depot = creerDepotDotations(db);
    await depot.enregistrer(dotation());
    await codeDuplication(depot.enregistrer(dotation()));
  });

  it('should push one modification per changed field with reason', async () => {
    const depot = creerDepotDotations(db);
    await depot.enregistrer(dotation());
    const maintenant = new Date('2026-02-01T09:00:00Z');
    const maj = await depot.modifier('p1', '2025', { elevesTranche1: 27, reportActif: false }, 'Rallonge', maintenant);
    assert.equal(maj.elevesTranche1, 27);
    assert.deepEqual(maj.modifications, [
      { date: maintenant, champ: 'elevesTranche1', ancienneValeur: 25, nouvelleValeur: 27, motif: 'Rallonge' },
    ]);
  });

  it('should push nothing when nothing changes', async () => {
    const depot = creerDepotDotations(db);
    await depot.enregistrer(dotation());
    const maj = await depot.modifier('p1', '2025', { elevesTranche1: 25 }, 'Rien');
    assert.deepEqual(maj.modifications ?? [], []);
  });

  it('should insert several, and list known years sorted without duplicates', async () => {
    const depot = creerDepotDotations(db);
    await depot.insererPlusieurs([
      dotation({ annee: '2026' }),
      dotation({ professeurId: 'p2', annee: '2026' }),
      dotation({ annee: '2025' }),
    ]);
    assert.deepEqual(await depot.anneesConnues(), ['2025', '2026']);
  });
});

describe('depenses', () => {
  const depense = (extra = {}) => ({ professeurId: 'p1', annee: '2025', montant: 500, ...extra });

  it('should create, read, update and delete', async () => {
    const depot = creerDepotDepenses(db);
    const cree = await depot.creer(depense());
    assert.equal(typeof cree._id, 'string');
    assert.equal((await depot.parId(cree._id)).montant, 500);
    assert.equal((await depot.modifier(cree._id, { montant: 700 })).montant, 700);
    await depot.supprimer(cree._id);
    assert.equal(await depot.parId(cree._id), null);
    assert.equal(await depot.parId('mal-forme'), null);
  });

  it('should filter by year and teacher', async () => {
    const depot = creerDepotDepenses(db);
    await depot.creer(depense());
    await depot.creer(depense({ professeurId: 'p2' }));
    await depot.creer(depense({ annee: '2026' }));
    assert.equal((await depot.lister({})).length, 3);
    assert.equal((await depot.lister({ annee: '2025' })).length, 2);
    assert.equal((await depot.lister({ annee: '2025', professeurId: 'p1' })).length, 1);
    assert.equal((await depot.listerParProfesseur('p1')).length, 2);
  });
});

describe('parametres', () => {
  it('should return null on a fresh database then the written config', async () => {
    const depot = creerDepotParametres(db);
    assert.equal(await depot.lire(), null);
    await depot.ecrire({ anneeCourante: '2025' });
    await depot.ecrire({ anneeCourante: '2026' });
    assert.equal((await depot.lire()).anneeCourante, '2026');
    assert.equal(await db.collection('parametres').countDocuments(), 1);
  });
});

describe('annees', () => {
  const fiche = (extra = {}) => ({
    _id: '2027', elevesEcole: 140, montantAlloueForce: null, tauxParEleve: 5250, tauxAdministratif: 1250, partTranche1: 75, modifications: [], ...extra,
  });

  it('should create then read a year sheet by its year', async () => {
    const depot = creerDepotAnnees(db);
    await depot.creer(fiche());
    const lue = await depot.lire('2027');
    assert.equal(lue._id, '2027');
    assert.equal(lue.elevesEcole, 140);
    assert.equal(await depot.lire('2030'), null);
  });

  it('should reject a second sheet for the same year', async () => {
    const depot = creerDepotAnnees(db);
    await depot.creer(fiche());
    await codeDuplication(depot.creer(fiche()));
  });

  it('should list sheets sorted by year', async () => {
    const depot = creerDepotAnnees(db);
    await depot.creer(fiche({ _id: '2027' }));
    await depot.creer(fiche({ _id: '2026' }));
    assert.deepEqual((await depot.lister()).map((f) => f._id), ['2026', '2027']);
  });

  it('should journal each changed field with its reason, and nothing when nothing changes', async () => {
    const depot = creerDepotAnnees(db);
    await depot.creer(fiche());
    const maintenant = new Date('2027-03-01T09:00:00Z');
    const maj = await depot.modifier('2027', { montantAlloueForce: 750000, elevesEcole: 140 }, 'devis', maintenant);
    assert.equal(maj.montantAlloueForce, 750000);
    assert.deepEqual(maj.modifications, [
      { date: maintenant, champ: 'montantAlloueForce', ancienneValeur: null, nouvelleValeur: 750000, motif: 'devis' },
    ]);
    const inchangee = await depot.modifier('2027', { elevesEcole: 140 }, 'rien');
    assert.equal(inchangee.modifications.length, 1);
    assert.equal(await depot.modifier('2030', { elevesEcole: 1 }, 'x'), null);
  });
});

describe('dotations, toutes années', () => {
  it('should list every dotation', async () => {
    const depot = creerDepotDotations(db);
    await depot.insererPlusieurs([{ professeurId: 'p1', annee: '2026' }, { professeurId: 'p1', annee: '2027' }]);
    assert.equal((await depot.listerTout()).length, 2);
  });
});

describe('professeurs, ordre', () => {
  it('should sort homonyms by identifier, so that ties in a split stay stable', async () => {
    const depot = creerDepotProfesseurs(db);
    const premier = await depot.creer({ nom: 'Martin', prenom: 'Léa' });
    const second = await depot.creer({ nom: 'Martin', prenom: 'Léa' });
    assert.deepEqual((await depot.lister()).map((p) => p._id), [premier._id, second._id].sort());
  });
});
