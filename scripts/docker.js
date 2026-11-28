import { spawn } from 'node:child_process';

export const MESSAGE_DOCKER_INDISPONIBLE = 'Docker ne répond pas, ou la base n’est pas démarrée. '
  + 'Lancez Docker Desktop, attendez qu’il soit prêt, puis tapez « docker compose up -d » dans le dossier de l’application, et recommencez.';

/**
 * Lance `docker compose <args>` dans le dossier de l'application et rend son code de sortie.
 * `entree` (flux lisible) alimente l'entrée standard, `sortie` (flux inscriptible) reçoit la sortie standard.
 * @param {string[]} args
 * @param {{ racineProjet: string, entree?: import('node:stream').Readable, sortie?: import('node:stream').Writable }} options
 * @returns {Promise<{ code: number, erreurs: string }>}
 */
export function composer(args, { racineProjet, entree, sortie }) {
  return new Promise((resolve, reject) => {
    const enfant = spawn('docker', ['compose', ...args], {
      cwd: racineProjet,
      stdio: [entree ? 'pipe' : 'ignore', sortie ? 'pipe' : 'ignore', 'pipe'],
    });
    let erreurs = '';
    enfant.stderr.on('data', (morceau) => { erreurs += morceau; });
    enfant.on('error', reject);
    // 'close' (et non 'exit') : tout le flux de sortie a été lu.
    enfant.on('close', (code) => resolve({ code: code ?? 1, erreurs }));
    if (entree) {
      enfant.stdin.on('error', () => {}); // le code de sortie dira ce qui a échoué
      entree.pipe(enfant.stdin);
    }
    if (sortie) enfant.stdout.pipe(sortie);
  });
}

/**
 * Vérifie que Docker répond et que le conteneur `mongo` tourne ; lève sinon.
 * @param {{ racineProjet: string }} options
 */
export async function verifierDockerParDefaut({ racineProjet }) {
  const { code } = await composer(['exec', '-T', 'mongo', 'mongodump', '--version'], { racineProjet }).catch(() => ({ code: 1 }));
  if (code !== 0) throw new Error('Docker ne répond pas.');
}

/**
 * Appelle `verifierDocker` et, s'il échoue, lève le message explicite plutôt qu'une erreur brute.
 * @param {(options: { racineProjet: string }) => Promise<void>} verifierDocker
 * @param {{ racineProjet: string }} options
 */
export async function exigerDocker(verifierDocker, options) {
  try {
    await verifierDocker(options);
  } catch {
    throw new Error(MESSAGE_DOCKER_INDISPONIBLE);
  }
}
