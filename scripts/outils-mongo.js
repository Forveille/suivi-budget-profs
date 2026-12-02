import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { MongoClient } from 'mongodb';
import { composer, exigerDocker, verifierDockerParDefaut } from './docker.js';

/**
 * Lance un exécutable et rend son code de sortie et ses erreurs.
 * `entree` alimente l'entrée standard, `sortie` reçoit la sortie standard.
 */
function lancer(executable, args, { entree, sortie } = {}) {
  return new Promise((resolve, reject) => {
    const enfant = spawn(executable, args, { stdio: [entree ? 'pipe' : 'ignore', sortie ? 'pipe' : 'ignore', 'pipe'] });
    let erreurs = '';
    enfant.stderr.on('data', (morceau) => { erreurs += morceau; });
    enfant.on('error', reject);
    enfant.on('close', (code) => resolve({ code: code ?? 1, erreurs }));
    if (entree) {
      enfant.stdin.on('error', () => {}); // le code de sortie dira ce qui a échoué
      entree.pipe(enfant.stdin);
    }
    if (sortie) enfant.stdout.pipe(sortie);
  });
}

/**
 * Les outils `mongodump` / `mongorestore`, d'où qu'ils viennent :
 * - **docker** (développement) : dans le conteneur `mongo` de `docker compose` ;
 * - **local** (ordinateur de l'école) : les exécutables du dossier `MONGO_OUTILS_DIR`, branchés sur `MONGO_URI`.
 * @param {{ env: Record<string, string | undefined>, racineProjet: string, verifierDocker?: Function }} options
 * `viderBase` supprime toute la base (avant une restitution), par le pilote MongoDB, dans les deux modes.
 * @returns {{ mode: 'docker' | 'local', exiger: () => Promise<void>, viderBase: (nomBase: string) => Promise<void>,
 *   executer: (outil: 'mongodump' | 'mongorestore', args: string[], flux?: object) => Promise<{ code: number, erreurs: string }> }}
 */
export function creerOutilsMongo({ env, racineProjet, verifierDocker = verifierDockerParDefaut }) {
  const dossier = env.MONGO_OUTILS_DIR;
  const uri = env.MONGO_URI ?? 'mongodb://127.0.0.1:27018/?directConnection=true';
  async function viderBase(nomBase) {
    const client = await MongoClient.connect(uri, { serverSelectionTimeoutMS: 5000 });
    try {
      await client.db(nomBase).dropDatabase();
    } finally {
      await client.close();
    }
  }
  if (!dossier) {
    return {
      mode: 'docker',
      viderBase,
      exiger: () => exigerDocker(verifierDocker, { racineProjet }),
      executer: (outil, args, flux = {}) => composer(['exec', '-T', 'mongo', outil, ...args], { racineProjet, ...flux }),
    };
  }
  const executable = (outil) => path.join(dossier, process.platform === 'win32' ? `${outil}.exe` : outil);
  return {
    mode: 'local',
    viderBase,
    async exiger() {
      if (!existsSync(executable('mongodump')) || !existsSync(executable('mongorestore'))) {
        throw new Error(`Outils MongoDB introuvables dans « ${dossier} » (variable MONGO_OUTILS_DIR) : relancez l’installation.`);
      }
    },
    executer: (outil, args, flux = {}) => lancer(executable(outil), [`--uri=${uri}`, ...args], flux),
  };
}
