import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';

/** Un port lu de l'environnement : entier de 0 à 65535, ou une `Error` qui nomme la variable. */
function lirePort(env, nom, defaut) {
  const brut = env[nom];
  if (brut === undefined || brut === '') return defaut;
  const port = Number(brut);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`${nom} doit être un numéro de port (entier de 0 à 65535), pas « ${brut} ».`);
  }
  return port;
}

/**
 * Configuration réseau du serveur, lue de l'environnement (fichier `.env`).
 * - `HOTE` : l'adresse d'écoute ; `127.0.0.1` par défaut (cette machine seulement),
 *   `0.0.0.0` pour l'ouvrir au réseau de l'école.
 * - `PORT` : 3000 par défaut ; 443 en HTTPS sur l'ordinateur de l'école.
 * - `HTTPS_PFX` (+ `HTTPS_PFX_MDP`) : le certificat ; présent, le site est servi en HTTPS.
 * - `PORT_REDIRECTION_HTTP` : un port (80) où un petit serveur renvoie `http://` vers `https://`.
 * @returns {{ hote: string, port: number, https: { pfx: Buffer, passphrase: string } | null, portRedirection: number | null }}
 */
export function lireConfiguration(env) {
  let https = null;
  if (env.HTTPS_PFX) {
    if (!existsSync(env.HTTPS_PFX)) throw new Error(`Certificat HTTPS introuvable : « ${env.HTTPS_PFX} » (variable HTTPS_PFX).`);
    https = { pfx: readFileSync(env.HTTPS_PFX), passphrase: env.HTTPS_PFX_MDP ?? '' };
  }
  return {
    hote: env.HOTE || '127.0.0.1',
    port: lirePort(env, 'PORT', 3000),
    https,
    portRedirection: lirePort(env, 'PORT_REDIRECTION_HTTP', null),
  };
}

/**
 * Gestionnaire d'un serveur `http` qui renvoie chaque demande vers la même adresse en `https`
 * (le professeur qui tape `http://pc-direction` arrive sur `https://pc-direction`).
 * @param {number} portHttps le port du site en HTTPS (omis de l'adresse quand c'est 443)
 */
export function creerRedirectionHttps(portHttps) {
  const suffixe = portHttps === 443 ? '' : `:${portHttps}`;
  return (requete, reponse) => {
    const hote = String(requete.headers.host ?? 'localhost').replace(/:\d+$/, '');
    reponse.writeHead(301, { Location: `https://${hote}${suffixe}${requete.url ?? '/'}` });
    reponse.end();
  };
}

/**
 * Démarre la redirection http → https. Si le port est déjà pris (un autre logiciel sur le port 80),
 * seule la redirection est perdue : l'erreur est signalée par `avertir`, jamais levée — le site HTTPS reste debout.
 * @param {{ portHttps: number, port: number, hote: string, avertir: (message: string) => void }} options
 */
export function demarrerRedirection({ portHttps, port, hote, avertir }) {
  const serveur = http.createServer(creerRedirectionHttps(portHttps));
  serveur.on('error', (erreur) => {
    avertir(`Redirection http → https impossible sur le port ${port} (${erreur.code ?? erreur.message}) : le site reste joignable en https.`);
  });
  serveur.listen(port, hote);
  return serveur;
}
