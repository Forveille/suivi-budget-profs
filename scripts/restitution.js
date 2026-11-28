import { createReadStream } from 'node:fs';
import { cp, mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { composer, exigerDocker, verifierDockerParDefaut } from './docker.js';
import { NOM_ARCHIVE_BASE, NOM_DOSSIER_DOCUMENTS } from './sauvegarde.js';

const existe = (chemin) => stat(chemin).then(() => true, () => false);

/**
 * Restaure la base et les documents depuis une sauvegarde. Destructif : la base et le dossier
 * des documents actuels sont remplacés, après confirmation.
 * @param {{ racineProjet: string, nomBase: string, dossierDocuments: string, archive?: string,
 *   confirmer: (question: string) => Promise<boolean>, verifierDocker?: Function }} options
 */
export async function restituer({
  racineProjet, nomBase, dossierDocuments, archive, confirmer, verifierDocker = verifierDockerParDefaut,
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
  const question = `Cette opération REMPLACE la base « ${nomBase} » et le dossier « ${documents} » `
    + `par le contenu de « ${dossierArchive} ». Ce qui s’y trouve actuellement sera perdu.`;
  if (!(await confirmer(question))) throw new Error('Restitution annulée : rien n’a été modifié.');

  const { code, erreurs } = await composer(
    ['exec', '-T', 'mongo', 'mongorestore', '--archive', '--drop', `--nsInclude=${nomBase}.*`],
    { racineProjet, entree: createReadStream(fichierBase) },
  );
  if (code !== 0) throw new Error(`mongorestore a échoué : ${erreurs.trim()}`);

  await rm(documents, { recursive: true, force: true });
  await mkdir(path.dirname(documents), { recursive: true });
  await cp(documentsSauvegardes, documents, { recursive: true });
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
    await restituer({
      racineProjet,
      nomBase: process.env.MONGO_BASE ?? 'suivi-budget-profs',
      dossierDocuments: process.env.DOCUMENTS_DIR ?? './documents',
      archive: process.argv[2],
      confirmer: confirmerAuTerminal,
    });
    console.log('Restitution terminée : la base et les documents sont ceux de la sauvegarde.');
  } catch (erreur) {
    console.error(`Restitution impossible : ${erreur.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await principal();
