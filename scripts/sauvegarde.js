import { createWriteStream } from 'node:fs';
import { cp, mkdir, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifierDockerParDefaut } from './docker.js';
import { creerOutilsMongo } from './outils-mongo.js';

export const NOM_ARCHIVE_BASE = 'base.archive';
export const NOM_DOSSIER_DOCUMENTS = 'documents';

const deuxChiffres = (n) => String(n).padStart(2, '0');

/** `2026-11-28_14-05-09` : trie dans l'ordre chronologique et reste un nom de dossier valide partout. */
function horodatage(date) {
  const jour = `${date.getFullYear()}-${deuxChiffres(date.getMonth() + 1)}-${deuxChiffres(date.getDate())}`;
  return `${jour}_${deuxChiffres(date.getHours())}-${deuxChiffres(date.getMinutes())}-${deuxChiffres(date.getSeconds())}`;
}

const existe = (chemin) => stat(chemin).then(() => true, () => false);

/** Le nom d'un dossier de sauvegarde : `2026-11-28_14-05-09`. Rien d'autre n'est jamais supprimé. */
const NOM_SAUVEGARDE = /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/;

/**
 * Supprime les vieilles sauvegardes pour que le disque ne se remplisse pas : garde les `garderDerniers`
 * plus récentes, plus la plus récente de chacun des `garderMois` derniers mois (mois en cours compris).
 * Seuls les dossiers nommés comme une sauvegarde sont concernés.
 * @returns {Promise<string[]>} les noms des dossiers supprimés
 */
export async function elaguerSauvegardes({ dossierSauvegardes, garderDerniers = 14, garderMois = 12, maintenant = new Date() }) {
  if (!(await existe(dossierSauvegardes))) return [];
  const sauvegardes = (await readdir(dossierSauvegardes, { withFileTypes: true }))
    .filter((entree) => entree.isDirectory() && NOM_SAUVEGARDE.test(entree.name))
    .map((entree) => entree.name)
    .sort()
    .reverse(); // la plus récente d'abord : le nom se trie dans l'ordre chronologique
  const gardees = new Set(sauvegardes.slice(0, garderDerniers));
  const moisGardes = new Set();
  for (let ecart = 0; ecart < garderMois; ecart += 1) {
    const date = new Date(maintenant.getFullYear(), maintenant.getMonth() - ecart, 1);
    moisGardes.add(`${date.getFullYear()}-${deuxChiffres(date.getMonth() + 1)}`);
  }
  for (const nom of sauvegardes) {
    const mois = nom.slice(0, 7);
    if (moisGardes.has(mois)) {
      gardees.add(nom); // la première rencontrée est la plus récente du mois
      moisGardes.delete(mois);
    }
  }
  const supprimees = sauvegardes.filter((nom) => !gardees.has(nom));
  for (const nom of supprimees) await rm(path.join(dossierSauvegardes, nom), { recursive: true, force: true });
  return supprimees;
}

/**
 * Écrit une sauvegarde datée : un `mongodump` de la base et une copie du dossier des documents,
 * côte à côte, parce que l'un sans l'autre ne restaure rien d'utile.
 * `outils` : mongodump par Docker (par défaut) ou par les outils locaux de l'ordinateur de l'école (voir outils-mongo.js).
 * @param {{ racineProjet: string, nomBase: string, dossierDocuments: string, dossierSauvegardes: string,
 *   verifierDocker?: Function, outils?: ReturnType<typeof creerOutilsMongo>, maintenant?: Date }} options
 * @returns {Promise<{ dossier: string }>}
 */
export async function sauvegarder({
  racineProjet, nomBase, dossierDocuments, dossierSauvegardes, verifierDocker = verifierDockerParDefaut,
  outils = creerOutilsMongo({ env: {}, racineProjet, verifierDocker }), maintenant = new Date(),
}) {
  await outils.exiger();
  const dossier = path.join(path.resolve(racineProjet, dossierSauvegardes), horodatage(maintenant));
  await mkdir(path.dirname(dossier), { recursive: true });
  await mkdir(dossier); // sans recursive : refuse d'écraser une sauvegarde de la même seconde

  try {
    const sortie = createWriteStream(path.join(dossier, NOM_ARCHIVE_BASE));
    const fini = new Promise((resolve, reject) => { sortie.on('close', resolve); sortie.on('error', reject); });
    const { code, erreurs } = await outils.executer('mongodump', ['--archive', `--db=${nomBase}`], { sortie });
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
    const dossierSauvegardes = path.resolve(racineProjet, process.env.SAUVEGARDE_DIR ?? '../sauvegardes-suivi-budget');
    const { dossier } = await sauvegarder({
      racineProjet,
      nomBase: process.env.MONGO_BASE ?? 'suivi-budget-profs',
      dossierDocuments: process.env.DOCUMENTS_DIR ?? './documents',
      dossierSauvegardes,
      outils: creerOutilsMongo({ env: process.env, racineProjet }),
    });
    console.log(`Sauvegarde écrite dans : ${dossier}`);
    // Seulement après une sauvegarde réussie : on ne supprime jamais l'ancienne avant d'avoir la nouvelle.
    const supprimees = await elaguerSauvegardes({ dossierSauvegardes });
    if (supprimees.length > 0) console.log(`${supprimees.length} ancienne(s) sauvegarde(s) supprimée(s) : on garde les 14 plus récentes et une par mois sur un an.`);
    console.log('Copiez ce dossier ailleurs (clé USB, OneDrive) : une sauvegarde sur la même machine ne protège pas d’une panne de la machine.');
  } catch (erreur) {
    console.error(`Sauvegarde impossible : ${erreur.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await principal();
