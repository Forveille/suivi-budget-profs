import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { avantChaque, apresTout } from './aide/base.js';
import { creerDossierTemporaire, supprimerDossierTemporaire } from './aide/multipart.js';
import { creerOutilsMongo } from '../scripts/outils-mongo.js';
import { sauvegarder } from '../scripts/sauvegarde.js';
import { restituer } from '../scripts/restitution.js';

const RACINE_PROJET = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NOM_BASE_TEST = process.env.MONGO_BASE_TEST ?? 'suivi-budget-profs-test';
/** Dossier des outils MongoDB (mongodump.exe…) pour l'essai réel du mode local ; sans lui, cet essai est sauté. */
const OUTILS_ESSAI = process.env.MONGO_OUTILS_DIR_TEST;

describe('outils MongoDB : Docker (développement) ou outils locaux (ordinateur de l’école)', () => {
  it('should passer par Docker quand MONGO_OUTILS_DIR est absent', () => {
    assert.equal(creerOutilsMongo({ env: {}, racineProjet: RACINE_PROJET }).mode, 'docker');
  });

  it('should passer par les outils locaux quand MONGO_OUTILS_DIR est donné', () => {
    assert.equal(creerOutilsMongo({ env: { MONGO_OUTILS_DIR: 'C:/SuiviBudget/outils/mongodb-tools/bin' }, racineProjet: RACINE_PROJET }).mode, 'local');
  });

  it('should refuser des outils locaux introuvables en nommant le dossier', async () => {
    const outils = creerOutilsMongo({ env: { MONGO_OUTILS_DIR: 'C:/nulle-part/bin' }, racineProjet: RACINE_PROJET });
    await assert.rejects(outils.exiger(), /Outils MongoDB introuvables dans « C:\/nulle-part\/bin »/);
  });

  it('should refuser de sauvegarder avec des outils introuvables, sans rien créer', async () => {
    const dossier = await creerDossierTemporaire();
    try {
      const outils = creerOutilsMongo({ env: { MONGO_OUTILS_DIR: path.join(dossier, 'absent') }, racineProjet: RACINE_PROJET });
      await assert.rejects(
        sauvegarder({ racineProjet: RACINE_PROJET, nomBase: NOM_BASE_TEST, dossierDocuments: dossier, dossierSauvegardes: path.join(dossier, 'sauvegardes'), outils }),
        /Outils MongoDB introuvables/,
      );
    } finally {
      await supprimerDossierTemporaire(dossier);
    }
  });
});

describe('sauvegarde et restitution avec les outils locaux (essai réel)', { skip: OUTILS_ESSAI ? false : 'MONGO_OUTILS_DIR_TEST absent' }, () => {
  let db;
  let dossier;

  before(async () => {
    assert.ok(NOM_BASE_TEST.endsWith('-test'), 'La base utilisée doit se terminer par -test.');
    db = await avantChaque();
    dossier = await creerDossierTemporaire();
  });
  after(async () => {
    await apresTout();
    await supprimerDossierTemporaire(dossier);
  });

  it('une sauvegarde faite avec mongodump.exe se restitue avec mongorestore.exe', async () => {
    const outils = creerOutilsMongo({
      env: { MONGO_OUTILS_DIR: OUTILS_ESSAI, MONGO_URI: 'mongodb://127.0.0.1:27018/?directConnection=true' },
      racineProjet: RACINE_PROJET,
    });
    const documents = path.join(dossier, 'documents');
    await mkdir(path.join(documents, '2026'), { recursive: true });
    await writeFile(path.join(documents, '2026', 'facture.pdf'), 'contenu');
    await db.collection('professeurs').insertOne({ _id: 'p1', nom: 'Durand', prenom: 'Éloïse', actif: true });

    const { dossier: archive } = await sauvegarder({
      racineProjet: RACINE_PROJET, nomBase: NOM_BASE_TEST, dossierDocuments: documents, dossierSauvegardes: path.join(dossier, 'sauvegardes'), outils,
    });
    await db.collection('professeurs').deleteMany({});
    await rm(documents, { recursive: true, force: true });

    await restituer({ racineProjet: RACINE_PROJET, nomBase: NOM_BASE_TEST, dossierDocuments: documents, archive, confirmer: async () => true, outils });
    assert.deepEqual(await db.collection('professeurs').find({}).toArray(), [{ _id: 'p1', nom: 'Durand', prenom: 'Éloïse', actif: true }]);
    assert.equal(await readFile(path.join(documents, '2026', 'facture.pdf'), 'utf8'), 'contenu');
  });
});
