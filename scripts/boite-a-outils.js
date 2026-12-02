import { execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Le `tar` de Windows (bsdtar) sait écrire un zip ; celui de Git Bash, non : on vise le bon. */
export const TAR = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';

const NOM_DOSSIER = 'suivi-budget-installation';
/** Ce que l'ordinateur de l'école doit recevoir du site : ni tests, ni documentation de travail, ni données. */
const CONTENU_APPLICATION = ['src', 'public', 'scripts', 'package.json', 'package-lock.json', 'README.md'];

const LISEZ_MOI = [
  'Suivi budget : installation sur l\'ordinateur de l\'école',
  '',
  '1. Dézippez ce dossier sur l\'ordinateur de l\'école (par exemple sur le Bureau).',
  '2. Double-cliquez sur Installer.cmd et acceptez la demande d\'autorisation de Windows.',
  '3. Attendez la fin (plusieurs minutes : les outils se téléchargent), puis lisez le résumé affiché.',
  '',
  'Pour mettre à jour le site plus tard : même chose avec la nouvelle boîte à outils.',
  'La base, les justificatifs, la configuration et les sauvegardes sont gardés.',
  '',
  'Le détail, pas à pas : application\\README.md, section « Installer sur l\'ordinateur de l\'école ».',
].join('\r\n');

const enCrlf = (texte) => texte.replace(/\r?\n/g, '\r\n');

/**
 * Fabrique la boîte à outils : un zip `suivi-budget-installation.zip` contenant `Installer.cmd`,
 * `installation\installer.ps1` et `application\` (le site, sans tests ni données).
 * Les fichiers Windows sont normalisés : fins de ligne CRLF, et BOM UTF-8 pour le script PowerShell
 * (Windows PowerShell 5.1 lit sinon les accents de travers).
 * @param {{ racineProjet: string, dossierSortie: string }} options
 * @returns {Promise<{ zip: string }>}
 */
export async function fabriquerBoiteAOutils({ racineProjet, dossierSortie }) {
  const dossier = path.join(dossierSortie, NOM_DOSSIER);
  const zip = path.join(dossierSortie, `${NOM_DOSSIER}.zip`);
  await rm(dossier, { recursive: true, force: true });
  await rm(zip, { force: true });
  await mkdir(path.join(dossier, 'installation'), { recursive: true });

  for (const element of CONTENU_APPLICATION) {
    await cp(path.join(racineProjet, element), path.join(dossier, 'application', element), { recursive: true });
  }
  const cmd = await readFile(path.join(racineProjet, 'installation', 'Installer.cmd'), 'utf8');
  await writeFile(path.join(dossier, 'Installer.cmd'), enCrlf(cmd));
  const ps1 = (await readFile(path.join(racineProjet, 'installation', 'installer.ps1'), 'utf8')).replace(/^\uFEFF/, '');
  await writeFile(path.join(dossier, 'installation', 'installer.ps1'), `\uFEFF${enCrlf(ps1)}`);
  await writeFile(path.join(dossier, 'LISEZ-MOI.txt'), `\uFEFF${LISEZ_MOI}\r\n`);

  execFileSync(TAR, ['-a', '-c', '-f', zip, '-C', dossierSortie, NOM_DOSSIER]);
  await rm(dossier, { recursive: true, force: true });
  return { zip };
}

async function principal() {
  const racineProjet = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  try {
    const { zip } = await fabriquerBoiteAOutils({ racineProjet, dossierSortie: path.join(racineProjet, 'dist') });
    console.log(`Boîte à outils prête : ${zip}`);
    console.log('Copiez ce zip sur l’ordinateur de l’école, dézippez-le, puis double-cliquez sur Installer.cmd.');
  } catch (erreur) {
    console.error(`Boîte à outils impossible à fabriquer : ${erreur.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await principal();
