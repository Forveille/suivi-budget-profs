import { createWriteStream } from 'node:fs';
import { cp, mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { composer, exigerDocker, verifierDockerParDefaut } from './docker.js';

export const NOM_ARCHIVE_BASE = 'base.archive';
export const NOM_DOSSIER_DOCUMENTS = 'documents';

const deuxChiffres = (n) => String(n).padStart(2, '0');

/** `2026-11-28_14-05-09` : trie dans l'ordre chronologique et reste un nom de dossier valide partout. */
function horodatage(date) {
  const jour = `${date.getFullYear()}-${deuxChiffres(date.getMonth() + 1)}-${deuxChiffres(date.getDate())}`;
  return `${jour}_${deuxChiffres(date.getHours())}-${deuxChiffres(date.getMinutes())}-${deuxChiffres(date.getSeconds())}`;
}

const existe = (chemin) => stat(chemin).then(() => true, () => false);

/**
 * Écrit une sauvegarde datée : un `mongodump` de la base et une copie du dossier des documents,
 * côte à côte, parce que l'un sans l'autre ne restaure rien d'utile.
 * @param {{ racineProjet: string, nomBase: string, dossierDocuments: string, dossierSauvegardes: string,
 *   verifierDocker?: Function, maintenant?: Date }} options
 * @returns {Promise<{ dossier: string }>}
 */
export async function sauvegarder({
  racineProjet, nomBase, dossierDocuments, dossierSauvegardes, verifierDocker = verifierDockerParDefaut, maintenant = new Date(),
}) {
  await exigerDocker(verifierDocker, { racineProjet });
  const dossier = path.join(path.resolve(racineProjet, dossierSauvegardes), horodatage(maintenant));
  await mkdir(path.dirname(dossier), { recursive: true });
  await mkdir(dossier); // sans recursive : refuse d'écraser une sauvegarde de la même seconde

  try {
    const sortie = createWriteStream(path.join(dossier, NOM_ARCHIVE_BASE));
    const fini = new Promise((resolve, reject) => { sortie.on('close', resolve); sortie.on('error', reject); });
    const { code, erreurs } = await composer(['exec', '-T', 'mongo', 'mongodump', '--archive', `--db=${nomBase}`], { racineProjet, sortie });
    await fini;
    if (code !== 0) throw new Error(`mongodump a échoué : ${erreurs.trim()}`);

    const documents = path.resolve(racineProjet, dossierDocuments);
    if (await existe(documents)) {
      await cp(documents, path.join(dossier, NOM_DOSSIER_DOCUMENTS), { recursive: true });
    } else {
      await mkdir(path.join(dossier, NOM_DOSSIER_DOCUMENTS));
    }
  } catch (erreur) {
    await rm(dossier, { recursive: true, force: true }); // pas de demi-sauvegarde qui aurait l'air valide
    throw erreur;
  }
  return { dossier };
}

async function principal() {
  await import('dotenv/config');
  const racineProjet = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  try {
    const { dossier } = await sauvegarder({
      racineProjet,
      nomBase: process.env.MONGO_BASE ?? 'suivi-budget-profs',
      dossierDocuments: process.env.DOCUMENTS_DIR ?? './documents',
      dossierSauvegardes: process.env.SAUVEGARDE_DIR ?? '../sauvegardes-suivi-budget',
    });
    console.log(`Sauvegarde écrite dans : ${dossier}`);
    console.log('Copiez ce dossier ailleurs (clé USB, OneDrive) : une sauvegarde sur la même machine ne protège pas d’une panne de la machine.');
  } catch (erreur) {
    console.error(`Sauvegarde impossible : ${erreur.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await principal();
