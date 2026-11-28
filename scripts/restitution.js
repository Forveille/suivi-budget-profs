import { createReadStream } from 'node:fs';
import { cp, mkdir, rename, stat } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { composer, exigerDocker, verifierDockerParDefaut } from './docker.js';
import { NOM_ARCHIVE_BASE, NOM_DOSSIER_DOCUMENTS } from './sauvegarde.js';

const deuxChiffres = (n) => String(n).padStart(2, '0');
const horodatageCompact = (d) => `${d.getFullYear()}${deuxChiffres(d.getMonth() + 1)}${deuxChiffres(d.getDate())}-${deuxChiffres(d.getHours())}${deuxChiffres(d.getMinutes())}${deuxChiffres(d.getSeconds())}`;

const existe = (chemin) => stat(chemin).then(() => true, () => false);

/**
 * Restaure la base et les documents depuis une sauvegarde, après confirmation. La base est remplacée ;
 * le dossier des documents actuel n'est pas détruit : il est déplacé dans un dossier voisin horodaté.
 * @returns {Promise<{ dossierRemplace: string | null }>} où est parti l'ancien dossier des documents
 * @param {{ racineProjet: string, nomBase: string, dossierDocuments: string, archive?: string,
 *   confirmer: (question: string) => Promise<boolean>, verifierDocker?: Function }} options
 */
export async function restituer({
  racineProjet, nomBase, dossierDocuments, archive, confirmer, verifierDocker = verifierDockerParDefaut, maintenant = new Date(),
}) {
  await exigerDocker(verifierDocker, { racineProjet });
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

  const { code, erreurs } = await composer(
    ['exec', '-T', 'mongo', 'mongorestore', '--archive', '--drop', `--nsInclude=${nomBase}.*`],
    { racineProjet, entree: createReadStream(fichierBase) },
  );
  if (code !== 0) throw new Error(`mongorestore a échoué : ${erreurs.trim()}`);

  const avaitDesDocuments = await existe(documents);
  if (avaitDesDocuments) await rename(documents, dossierRemplace);
  await mkdir(path.dirname(documents), { recursive: true });
  try {
    await cp(documentsSauvegardes, documents, { recursive: true });
  } catch (erreur) {
    const ou = avaitDesDocuments ? ` Vos anciens justificatifs ne sont pas perdus : ils sont dans « ${dossierRemplace} ».` : '';
    throw new Error(`la copie des documents a échoué (${erreur.message}).${ou}`);
  }
  return { dossierRemplace: avaitDesDocuments ? dossierRemplace : null };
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
    const { dossierRemplace } = await restituer({
      racineProjet,
      nomBase: process.env.MONGO_BASE ?? 'suivi-budget-profs',
      dossierDocuments: process.env.DOCUMENTS_DIR ?? './documents',
      archive: process.argv[2],
      confirmer: confirmerAuTerminal,
    });
    console.log('Restitution terminée : la base et les documents sont ceux de la sauvegarde.');
    if (dossierRemplace) console.log(`Les anciens documents n’ont pas été détruits : ils sont dans « ${dossierRemplace} ».`);
  } catch (erreur) {
    console.error(`Restitution impossible : ${erreur.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await principal();
