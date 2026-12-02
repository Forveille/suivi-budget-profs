import { createReadStream } from 'node:fs';
import { cp, mkdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { verifierDockerParDefaut } from './docker.js';
import { creerOutilsMongo } from './outils-mongo.js';
import { NOM_ARCHIVE_BASE, NOM_DOSSIER_DOCUMENTS, sauvegarder } from './sauvegarde.js';

const deuxChiffres = (n) => String(n).padStart(2, '0');
const horodatageCompact = (d) => `${d.getFullYear()}${deuxChiffres(d.getMonth() + 1)}${deuxChiffres(d.getDate())}-${deuxChiffres(d.getHours())}${deuxChiffres(d.getMinutes())}${deuxChiffres(d.getSeconds())}`;

const existe = (chemin) => stat(chemin).then(() => true, () => false);

/**
 * Restaure la base et les documents depuis une sauvegarde, après confirmation. La base est remplacée ;
 * le dossier des documents actuel n'est pas détruit : il est déplacé dans un dossier voisin horodaté.
 * `sauvegarderAvant` (facultatif) fait une sauvegarde de l'état actuel juste avant de vider la base.
 * @returns {Promise<{ dossierRemplace: string | null, securite: string | null }>} où sont partis l'ancien dossier
 *   des documents et la sauvegarde de sécurité
 * @param {{ racineProjet: string, nomBase: string, dossierDocuments: string, archive?: string,
 *   confirmer: (question: string) => Promise<boolean>, verifierDocker?: Function, outils?: ReturnType<typeof creerOutilsMongo>,
 *   sauvegarderAvant?: () => Promise<{ dossier: string }> }} options
 */
export async function restituer({
  racineProjet, nomBase, dossierDocuments, archive, confirmer, verifierDocker = verifierDockerParDefaut,
  outils = creerOutilsMongo({ env: {}, racineProjet, verifierDocker }), sauvegarderAvant = null, maintenant = new Date(),
}) {
  await outils.exiger();
  if (!archive) throw new Error('Indiquez le dossier de la sauvegarde à restituer : npm run restitution <dossier>');
  const dossierArchive = path.resolve(archive);
  const fichierBase = path.join(dossierArchive, NOM_ARCHIVE_BASE);
  const documentsSauvegardes = path.join(dossierArchive, NOM_DOSSIER_DOCUMENTS);
  if (!(await existe(dossierArchive))) throw new Error(`Archive introuvable : « ${dossierArchive} » n’existe pas.`);
  if (!(await existe(fichierBase)) || !(await existe(documentsSauvegardes))) {
    throw new Error(`Archive introuvable ou incomplète : « ${dossierArchive} » doit contenir ${NOM_ARCHIVE_BASE} et ${NOM_DOSSIER_DOCUMENTS}/.`);
  }

  const documents = path.resolve(racineProjet, dossierDocuments);
  const dossierRemplace = `${documents}-remplaces-${horodatageCompact(maintenant)}`;
  const question = `Cette opération REMPLACE la base « ${nomBase} » (son contenu actuel sera perdu) et le dossier « ${documents} » `
    + `par le contenu de « ${dossierArchive} ». Le dossier des documents actuel ne sera pas détruit : il sera déplacé dans « ${dossierRemplace} ».`;
  if (!(await confirmer(question))) throw new Error('Restitution annulée : rien n’a été modifié.');

  const restaurer = (options) => outils.executer('mongorestore', ['--archive', '--drop', `--nsInclude=${nomBase}.*`, ...options], { entree: createReadStream(fichierBase) });
  // 1. Lecture à blanc : une archive abîmée est refusée avant de toucher à quoi que ce soit.
  const essai = await restaurer(['--dryRun']);
  if (essai.code !== 0) throw new Error(`mongorestore a échoué : ${essai.erreurs.trim()}`);

  // 2. Sauvegarde de sécurité de l'état actuel : si la suite échoue, on peut toujours revenir en arrière.
  const securite = sauvegarderAvant ? (await sauvegarderAvant()).dossier : null;

  // 3. Les justificatifs actuels partent à côté avant de toucher à la base : si Windows refuse (fichier ouvert), rien n'a bougé.
  const avaitDesDocuments = await existe(documents);
  if (avaitDesDocuments) await rename(documents, dossierRemplace);

  try {
    // 4. La base est vidée en entier (--drop seul laisserait les collections apparues depuis la sauvegarde), puis restaurée.
    await outils.viderBase(nomBase);
    const { code, erreurs } = await restaurer([]);
    if (code !== 0) throw new Error(`mongorestore a échoué : ${erreurs.trim()}`);
    await mkdir(path.dirname(documents), { recursive: true });
    await cp(documentsSauvegardes, documents, { recursive: true });
  } catch (erreur) {
    // Les justificatifs actuels reviennent à leur place ; la base, elle, se récupère par la sauvegarde de sécurité.
    let justificatifs = '';
    try {
      await rm(documents, { recursive: true, force: true });
      if (avaitDesDocuments) await rename(dossierRemplace, documents);
    } catch {
      justificatifs = avaitDesDocuments ? ` Vos justificatifs actuels ne sont pas perdus : ils sont dans « ${dossierRemplace} ».` : '';
    }
    const retour = securite ? ` Pour revenir à l'état d'avant, restituez la sauvegarde de sécurité « ${securite} ».` : '';
    throw new Error(`${erreur.message}.${justificatifs}${retour}`);
  }
  return { dossierRemplace: avaitDesDocuments ? dossierRemplace : null, securite };
}

/** Pose la question dans le terminal ; seule la réponse « oui » compte. */
async function confirmerAuTerminal(question) {
  const lecteur = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const reponse = await lecteur.question(`${question}\nTapez « oui » pour continuer : `);
    return reponse.trim().toLowerCase() === 'oui';
  } finally {
    lecteur.close();
  }
}

async function principal() {
  await import('dotenv/config');
  const racineProjet = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  try {
    const nomBase = process.env.MONGO_BASE ?? 'suivi-budget-profs';
    const dossierDocuments = process.env.DOCUMENTS_DIR ?? './documents';
    const outils = creerOutilsMongo({ env: process.env, racineProjet });
    const { dossierRemplace, securite } = await restituer({
      racineProjet,
      nomBase,
      dossierDocuments,
      archive: process.argv[2],
      confirmer: confirmerAuTerminal,
      outils,
      sauvegarderAvant: () => sauvegarder({
        racineProjet, nomBase, dossierDocuments, outils, dossierSauvegardes: process.env.SAUVEGARDE_DIR ?? '../sauvegardes-suivi-budget',
      }),
    });
    console.log('Restitution terminée : la base et les documents sont ceux de la sauvegarde.');
    if (securite) console.log(`L’état d’avant la restitution est sauvegardé dans « ${securite} ».`);
    if (dossierRemplace) console.log(`Les anciens documents n’ont pas été détruits : ils sont dans « ${dossierRemplace} ».`);
  } catch (erreur) {
    console.error(`Restitution impossible : ${erreur.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await principal();
