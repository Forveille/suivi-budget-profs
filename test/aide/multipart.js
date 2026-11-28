import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

/**
 * Fabrique un corps `multipart/form-data` pour `app.inject`.
 * @param {Record<string, string>} champs
 * @param {{ nom?: string, nomOrigine: string, typeMime?: string, contenu: Buffer | string }[]} [fichiers]
 */
export function corpsMultipart(champs, fichiers = []) {
  const frontiere = `----test-${randomUUID()}`;
  const morceaux = [];
  for (const [nom, valeur] of Object.entries(champs)) {
    morceaux.push(Buffer.from(`--${frontiere}\r\nContent-Disposition: form-data; name="${nom}"\r\n\r\n${valeur}\r\n`));
  }
  for (const { nom = 'justificatif', nomOrigine, typeMime = 'application/pdf', contenu } of fichiers) {
    morceaux.push(Buffer.from(
      `--${frontiere}\r\nContent-Disposition: form-data; name="${nom}"; filename="${nomOrigine}"\r\nContent-Type: ${typeMime}\r\n\r\n`,
    ));
    morceaux.push(Buffer.from(contenu), Buffer.from('\r\n'));
  }
  morceaux.push(Buffer.from(`--${frontiere}--\r\n`));
  return { payload: Buffer.concat(morceaux), headers: { 'content-type': `multipart/form-data; boundary=${frontiere}` } };
}

/** Dossier de documents jetable, dans le dossier temporaire du système, jamais `documents/`. */
export const creerDossierTemporaire = () => mkdtemp(path.join(tmpdir(), 'budget-profs-test-'));

export const supprimerDossierTemporaire = (dossier) => rm(dossier, { recursive: true, force: true });

/** Chemins relatifs (séparateur `/`) de tous les fichiers du dossier, triés. */
export async function listerFichiers(dossier) {
  const entrees = await readdir(dossier, { recursive: true, withFileTypes: true });
  return entrees
    .filter((entree) => entree.isFile())
    .map((entree) => path.relative(dossier, path.join(entree.parentPath, entree.name)).split(path.sep).join('/'))
    .sort();
}
