import { mkdir, rename, stat } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { creerIndex } from '../src/base.js';
import { estAnneeValide } from '../src/domaine/annees.js';

const deuxChiffres = (n) => String(n).padStart(2, '0');
const horodatageCompact = (d) => `${d.getFullYear()}${deuxChiffres(d.getMonth() + 1)}${deuxChiffres(d.getDate())}-${deuxChiffres(d.getHours())}${deuxChiffres(d.getMinutes())}${deuxChiffres(d.getSeconds())}`;
const existe = (chemin) => stat(chemin).then(() => true, () => false);

/**
 * Passage ponctuel à l'année civile, sur une base qui ne contient que des essais : garde les
 * professeurs, leurs comptes et les sessions ; vide les dotations, les dépenses et les fiches
 * d'année ; déplace les justificatifs (jamais détruits) dans un dossier voisin horodaté ;
 * enregistre l'année courante donnée.
 * @param {{ db: import('mongodb').Db, racineProjet: string, dossierDocuments: string, annee: string,
 *   confirmer: (question: string) => Promise<boolean>, maintenant?: Date }} options
 * @returns {Promise<{ dossierRemplace: string | null }>}
 */
export async function passerEnAnneeCivile({ db, racineProjet, dossierDocuments, annee, confirmer, maintenant = new Date() }) {
  if (!estAnneeValide(annee)) throw new Error(`Année invalide : « ${annee ?? ''} ». Indiquez une année civile, par exemple 2026.`);
  const documents = path.resolve(racineProjet, dossierDocuments);
  const dossierRemplace = `${documents}-remplaces-${horodatageCompact(maintenant)}`;
  const question = `Cette opération EFFACE toutes les dotations et toutes les dépenses de la base « ${db.databaseName} », `
    + `garde les professeurs et leurs comptes, et fait de ${annee} l’année courante. Les justificatifs ne sont pas détruits : `
    + `le dossier « ${documents} » sera déplacé dans « ${dossierRemplace} ». Avez-vous lancé « npm run sauvegarde » ?`;
  if (!(await confirmer(question))) throw new Error('Passage annulé : rien n’a été modifié.');

  for (const nom of ['dotations', 'depenses', 'annees']) await db.collection(nom).deleteMany({});
  // Les index se posent après l'effacement : sur les anciennes dotations, l'index unique (professeur, année) échouerait.
  await creerIndex(db);
  await db.collection('parametres').replaceOne({ _id: 'config' }, { anneeCourante: annee }, { upsert: true });

  const avaitDesDocuments = await existe(documents);
  if (avaitDesDocuments) await rename(documents, dossierRemplace);
  await mkdir(documents, { recursive: true });
  return { dossierRemplace: avaitDesDocuments ? dossierRemplace : null };
}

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
  const { connecter, fermer } = await import('../src/base.js');
  const racineProjet = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  try {
    const db = await connecter({ uri: process.env.MONGO_URI, nomBase: process.env.MONGO_BASE });
    const { dossierRemplace } = await passerEnAnneeCivile({
      db,
      racineProjet,
      dossierDocuments: process.env.DOCUMENTS_DIR ?? './documents',
      annee: process.argv[2],
      confirmer: confirmerAuTerminal,
    });
    console.log(`Passage terminé : ${process.argv[2]} est l’année courante. Ouvrez l’administration pour saisir les élèves de l’école et les effectifs.`);
    if (dossierRemplace) console.log(`Les anciens justificatifs n’ont pas été détruits : ils sont dans « ${dossierRemplace} ».`);
  } catch (erreur) {
    console.error(`Passage impossible : ${erreur.message}`);
    process.exitCode = 1;
  } finally {
    await fermer();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await principal();
