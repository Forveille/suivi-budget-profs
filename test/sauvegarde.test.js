import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { avantChaque, apresTout } from './aide/base.js';
import { creerDossierTemporaire, supprimerDossierTemporaire } from './aide/multipart.js';
import { sauvegarder } from '../scripts/sauvegarde.js';
import { restituer } from '../scripts/restitution.js';

const RACINE_PROJET = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COLLECTIONS = ['professeurs', 'comptes', 'dotations', 'depenses', 'parametres', 'annees'];
const NOM_BASE_TEST = process.env.MONGO_BASE_TEST ?? 'suivi-budget-profs-test';

const instantane = async (db) => Object.fromEntries(await Promise.all(
  COLLECTIONS.map(async (nom) => [nom, await db.collection(nom).find({}).sort({ _id: 1 }).toArray()]),
));

describe('sauvegarde et restitution', () => {
  let db;
  let dossierTemporaire;

  before(async () => {
    // Garde-fou : ces tests vident la base et un dossier ; jamais la base réelle.
    assert.ok(NOM_BASE_TEST.endsWith('-test'), 'La base utilisée doit se terminer par -test.');
    db = await avantChaque();
    dossierTemporaire = await creerDossierTemporaire();
  });
  after(async () => {
    await apresTout();
    await supprimerDossierTemporaire(dossierTemporaire);
  });

  it('une sauvegarde se restitue à l’identique', async () => {
    const documents = path.join(dossierTemporaire, 'documents');
    const sauvegardes = path.join(dossierTemporaire, 'sauvegardes');
    await mkdir(path.join(documents, '2026'), { recursive: true });
    const contenu = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x00, 0xff, 0x10, 0xe9]);
    await writeFile(path.join(documents, '2026', 'facture.pdf'), contenu);

    await db.collection('professeurs').insertOne({ _id: 'p1', nom: 'Durand', prenom: 'Éloïse', actif: true });
    await db.collection('comptes').insertOne({ _id: 'c1', identifiant: 'eloise.durand', role: 'professeur', professeurId: 'p1', actif: true });
    await db.collection('dotations').insertOne({ _id: 'd1', professeurId: 'p1', annee: '2026', montantCentimes: 12050 });
    await db.collection('depenses').insertOne({
      _id: 'x1', professeurId: 'p1', annee: '2026', montantCentimes: 1999, date: new Date('2026-10-03T00:00:00Z'),
      document: { nomOrigine: 'facture.pdf', cheminRelatif: '2026/facture.pdf' },
    });
    await db.collection('parametres').insertOne({ _id: 'courant', anneeCourante: '2026' });
    await db.collection('annees').insertOne({ _id: '2026', elevesEcole: 140, montantAlloueForce: null });
    const avant = await instantane(db);

    const { dossier } = await sauvegarder({
      racineProjet: RACINE_PROJET, nomBase: NOM_BASE_TEST, dossierDocuments: documents, dossierSauvegardes: sauvegardes,
    });
    assert.ok(dossier.startsWith(sauvegardes), 'L’archive doit être rangée dans le dossier de sauvegarde.');

    await Promise.all(COLLECTIONS.map((nom) => db.collection(nom).deleteMany({})));
    await rm(documents, { recursive: true, force: true });
    assert.equal(await db.collection('depenses').countDocuments(), 0, 'La base doit être vide avant la restitution.');

    await restituer({
      racineProjet: RACINE_PROJET, nomBase: NOM_BASE_TEST, dossierDocuments: documents, archive: dossier, confirmer: async () => true,
    });

    assert.deepEqual(await instantane(db), avant, 'Professeurs, comptes, dotations et dépenses doivent être identiques.');
    assert.deepEqual(await readFile(path.join(documents, '2026', 'facture.pdf')), contenu, 'Le justificatif doit être identique octet pour octet.');
  });

  it('la restitution remet toute la base dans l’état de la sauvegarde, y compris une collection apparue depuis', async () => {
    const documents = path.join(dossierTemporaire, 'documents-collection-nouvelle');
    await mkdir(documents, { recursive: true });
    await db.collection('depensesExtraScolaires').drop().catch(() => {}); // n'existe pas encore au moment de la sauvegarde
    await db.collection('professeurs').deleteMany({});
    await db.collection('professeurs').insertOne({ _id: 'p-avant', nom: 'Avant', prenom: 'Sauvegarde', actif: true });
    const { dossier } = await sauvegarder({
      racineProjet: RACINE_PROJET, nomBase: NOM_BASE_TEST, dossierDocuments: documents, dossierSauvegardes: path.join(dossierTemporaire, 'sauvegardes-nouvelle'),
    });
    await db.collection('depensesExtraScolaires').insertOne({ annee: '2026', date: '2026-05-02', libelle: 'Car', montant: 30000, document: null });
    await db.collection('professeurs').insertOne({ _id: 'p-apres', nom: 'Apres', prenom: 'Sauvegarde', actif: true });

    await restituer({ racineProjet: RACINE_PROJET, nomBase: NOM_BASE_TEST, dossierDocuments: documents, archive: dossier, confirmer: async () => true });

    assert.equal(await db.collection('depensesExtraScolaires').countDocuments(), 0, 'la dépense saisie après la sauvegarde a disparu');
    assert.deepEqual((await db.collection('professeurs').find({}).toArray()).map((p) => p._id), ['p-avant']);
  });

  it('la restitution demande confirmation en nommant la base et le dossier, et n’écrase rien si on refuse', async () => {
    const documents = path.join(dossierTemporaire, 'documents-confirmation');
    const sauvegardes = path.join(dossierTemporaire, 'sauvegardes-confirmation');
    await mkdir(documents, { recursive: true });
    await writeFile(path.join(documents, 'a.txt'), 'a');
    const { dossier } = await sauvegarder({
      racineProjet: RACINE_PROJET, nomBase: NOM_BASE_TEST, dossierDocuments: documents, dossierSauvegardes: sauvegardes,
    });
    await writeFile(path.join(documents, 'b.txt'), 'b');

    let question = '';
    await assert.rejects(
      restituer({
        racineProjet: RACINE_PROJET, nomBase: NOM_BASE_TEST, dossierDocuments: documents, archive: dossier,
        confirmer: async (texte) => { question = texte; return false; },
      }),
      /annulée/i,
    );
    assert.ok(question.includes(NOM_BASE_TEST), 'La question doit nommer la base visée.');
    assert.ok(question.includes(path.resolve(documents)), 'La question doit nommer le dossier visé.');
    assert.deepEqual((await readdir(documents)).sort(), ['a.txt', 'b.txt'], 'Un refus ne doit rien toucher.');
  });

  it('la restitution déplace les documents actuels dans un dossier voisin au lieu de les détruire', async () => {
    const documents = path.join(dossierTemporaire, 'documents-remplaces');
    const sauvegardes = path.join(dossierTemporaire, 'sauvegardes-remplaces');
    await mkdir(documents, { recursive: true });
    await writeFile(path.join(documents, 'ancien.txt'), 'dans la sauvegarde');
    const { dossier } = await sauvegarder({
      racineProjet: RACINE_PROJET, nomBase: NOM_BASE_TEST, dossierDocuments: documents, dossierSauvegardes: sauvegardes,
    });
    await writeFile(path.join(documents, 'recent.txt'), 'saisi après la sauvegarde');

    let question = '';
    const { dossierRemplace } = await restituer({
      racineProjet: RACINE_PROJET, nomBase: NOM_BASE_TEST, dossierDocuments: documents, archive: dossier,
      confirmer: async (texte) => { question = texte; return true; },
    });

    assert.deepEqual((await readdir(documents)).sort(), ['ancien.txt'], 'Le dossier actif doit être celui de la sauvegarde.');
    assert.match(path.basename(dossierRemplace), /^documents-remplaces-remplaces-\d{8}-\d{6}$/, 'Le dossier voisin doit être horodaté.');
    assert.equal(path.dirname(dossierRemplace), path.dirname(path.resolve(documents)), 'Le dossier remplacé doit être voisin.');
    assert.equal(await readFile(path.join(dossierRemplace, 'recent.txt'), 'utf8'), 'saisi après la sauvegarde', 'Le justificatif récent doit être retrouvable.');
    assert.ok(question.includes('déplacé'), 'La confirmation doit dire que l’ancien dossier est déplacé, pas détruit.');
  });

  it('une restitution dont mongorestore échoue laisse le dossier des documents intact', async () => {
    const documents = path.join(dossierTemporaire, 'documents-archive-corrompue');
    const archive = path.join(dossierTemporaire, 'archive-corrompue');
    await mkdir(documents, { recursive: true });
    await writeFile(path.join(documents, 'precieux.txt'), 'à ne pas perdre');
    await mkdir(path.join(archive, 'documents'), { recursive: true });
    await writeFile(path.join(archive, 'documents', 'autre.txt'), 'x');
    await writeFile(path.join(archive, 'base.archive'), 'ceci n’est pas une archive mongodump');
    await assert.rejects(
      restituer({
        racineProjet: RACINE_PROJET, nomBase: NOM_BASE_TEST, dossierDocuments: documents, archive, confirmer: async () => true,
      }),
      /mongorestore a échoué/,
    );
    assert.deepEqual(await readdir(documents), ['precieux.txt'], 'Le dossier des documents ne doit pas avoir bougé.');
    assert.equal(await readFile(path.join(documents, 'precieux.txt'), 'utf8'), 'à ne pas perdre');
    const voisins = (await readdir(dossierTemporaire)).filter((nom) => nom.startsWith('documents-archive-corrompue-remplaces-'));
    assert.deepEqual(voisins, [], 'Aucun dossier « remplacés » ne doit avoir été créé.');
  });

  it('la restitution refuse une archive inexistante avec un message clair', async () => {
    const documents = path.join(dossierTemporaire, 'documents-intact');
    await mkdir(documents, { recursive: true });
    await writeFile(path.join(documents, 'intact.txt'), 'x');
    let confirmations = 0;
    await assert.rejects(
      restituer({
        racineProjet: RACINE_PROJET, nomBase: NOM_BASE_TEST, dossierDocuments: documents,
        archive: path.join(dossierTemporaire, 'nexiste-pas'), confirmer: async () => { confirmations += 1; return true; },
      }),
      /archive.*introuvable|introuvable.*archive/i,
    );
    assert.equal(confirmations, 0, 'Aucune confirmation ne doit être demandée pour une archive inexistante.');
    assert.deepEqual(await readdir(documents), ['intact.txt']);
  });

  it('les scripts refusent de tourner quand Docker ne répond pas, en disant quoi lancer', async () => {
    const dockerMort = async () => { throw new Error('daemon injoignable'); };
    const options = { racineProjet: RACINE_PROJET, nomBase: NOM_BASE_TEST, dossierDocuments: dossierTemporaire, verifierDocker: dockerMort };
    await assert.rejects(
      sauvegarder({ ...options, dossierSauvegardes: path.join(dossierTemporaire, 'jamais') }),
      /Docker Desktop.*docker compose up -d/s,
    );
    await assert.rejects(
      restituer({ ...options, archive: dossierTemporaire, confirmer: async () => true }),
      /Docker Desktop.*docker compose up -d/s,
    );
  });
});

describe('tri des sauvegardes : le disque ne se remplit pas', () => {
  it('should garder les 14 plus récentes et la dernière de chacun des 12 derniers mois, et rien supprimer d’autre', async () => {
    const { elaguerSauvegardes } = await import('../scripts/sauvegarde.js');
    const dossier = await creerDossierTemporaire();
    try {
      const noms = [];
      // 30 sauvegardes quotidiennes en novembre 2026, et deux par mois de janvier 2025 à octobre 2026.
      for (let jour = 1; jour <= 30; jour += 1) noms.push(`2026-11-${String(jour).padStart(2, '0')}_12-30-00`);
      for (let mois = 0; mois < 22; mois += 1) {
        const date = new Date(2025, mois, 1);
        const prefixe = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
        noms.push(`${prefixe}-05_12-30-00`, `${prefixe}-20_12-30-00`);
      }
      for (const nom of [...noms, 'a-garder-pas-une-sauvegarde']) await mkdir(path.join(dossier, nom));

      const supprimees = await elaguerSauvegardes({ dossierSauvegardes: dossier, maintenant: new Date(2026, 11, 2) });

      const restantes = (await readdir(dossier)).sort();
      const attendues = [
        ...noms.filter((n) => n.startsWith('2026-11-') && Number(n.slice(8, 10)) >= 17), // les 14 plus récentes
        // la plus récente de chaque mois, de janvier à octobre 2026 : 12 mois en comptant décembre (vide) et novembre (déjà gardé)
        ...['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'].map((m) => `${m}-20_12-30-00`),
        'a-garder-pas-une-sauvegarde',
      ].sort();
      assert.deepEqual(restantes, attendues);
      assert.equal(supprimees.length, noms.length + 1 - attendues.length);
    } finally {
      await supprimerDossierTemporaire(dossier);
    }
  });
});

describe('restitution : jamais de base vide sans moyen de revenir en arrière', () => {
  /** Outils simulés : la lecture à blanc et la vraie restauration répondent comme on le demande. */
  const outilsSimules = ({ journal, codeRestauration }) => ({
    mode: 'simule',
    exiger: async () => {},
    viderBase: async () => { journal.push('vider'); },
    executer: async (outil, args, { entree } = {}) => {
      entree?.resume();
      const aBlanc = args.includes('--dryRun');
      journal.push(aBlanc ? 'lecture à blanc' : 'restaurer');
      return aBlanc ? { code: 0, erreurs: '' } : { code: codeRestauration, erreurs: 'archive tronquée' };
    },
  });

  const preparerArchive = async (dossier) => {
    const archive = path.join(dossier, 'archive');
    await mkdir(path.join(archive, 'documents'), { recursive: true });
    await writeFile(path.join(archive, 'base.archive'), 'contenu');
    await writeFile(path.join(archive, 'documents', 'ancien.txt'), 'de la sauvegarde');
    const documents = path.join(dossier, 'documents');
    await mkdir(documents, { recursive: true });
    await writeFile(path.join(documents, 'actuel.txt'), 'à ne pas perdre');
    return { archive, documents };
  };

  it('should faire une sauvegarde de sécurité après la lecture à blanc et avant de vider la base', async () => {
    const dossier = await creerDossierTemporaire();
    try {
      const { archive, documents } = await preparerArchive(dossier);
      const journal = [];
      await restituer({
        racineProjet: RACINE_PROJET, nomBase: 'suivi-budget-profs-test', dossierDocuments: documents, archive, confirmer: async () => true,
        outils: outilsSimules({ journal, codeRestauration: 0 }),
        sauvegarderAvant: async () => { journal.push('sécurité'); return { dossier: path.join(dossier, 'securite') }; },
      });
      assert.deepEqual(journal, ['lecture à blanc', 'sécurité', 'vider', 'restaurer']);
      assert.deepEqual(await readdir(documents), ['ancien.txt']);
    } finally {
      await supprimerDossierTemporaire(dossier);
    }
  });

  it('should remettre les justificatifs en place et nommer la sauvegarde de sécurité si la restauration échoue après le vidage', async () => {
    const dossier = await creerDossierTemporaire();
    try {
      const { archive, documents } = await preparerArchive(dossier);
      const securite = path.join(dossier, 'sauvegardes', '2026-12-02_10-00-00');
      await assert.rejects(
        restituer({
          racineProjet: RACINE_PROJET, nomBase: 'suivi-budget-profs-test', dossierDocuments: documents, archive, confirmer: async () => true,
          outils: outilsSimules({ journal: [], codeRestauration: 1 }),
          sauvegarderAvant: async () => ({ dossier: securite }),
        }),
        (erreur) => erreur.message.includes('mongorestore a échoué') && erreur.message.includes(securite),
      );
      assert.deepEqual(await readdir(documents), ['actuel.txt'], 'les justificatifs actuels sont revenus');
      assert.equal(await readFile(path.join(documents, 'actuel.txt'), 'utf8'), 'à ne pas perdre');
      assert.deepEqual((await readdir(dossier)).filter((n) => n.startsWith('documents-remplaces-')), [], 'aucun dossier « remplacés » ne reste');
    } finally {
      await supprimerDossierTemporaire(dossier);
    }
  });
});
