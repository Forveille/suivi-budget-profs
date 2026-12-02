import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { creerDossierTemporaire, supprimerDossierTemporaire } from './aide/multipart.js';
import { fabriquerBoiteAOutils, TAR } from '../scripts/boite-a-outils.js';

const RACINE_PROJET = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = readFileSync(path.join(RACINE_PROJET, 'installation', 'installer.ps1'), 'utf8');
const DOSSIER = 'suivi-budget-installation';

describe('boîte à outils d’installation (npm run boite-a-outils)', () => {
  let sortie;
  let zip;
  let entrees;
  const lireDansZip = (chemin) => execFileSync(TAR, ['-x', '-O', '-f', zip, chemin]);

  before(async () => {
    sortie = await creerDossierTemporaire();
    ({ zip } = await fabriquerBoiteAOutils({ racineProjet: RACINE_PROJET, dossierSortie: sortie }));
    entrees = execFileSync(TAR, ['-t', '-f', zip], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean).map((e) => e.replace(/\\/g, '/'));
  });
  after(() => supprimerDossierTemporaire(sortie));

  it('should contenir Installer.cmd, l’installateur et le site prêt à installer', () => {
    for (const attendu of ['Installer.cmd', 'installation/installer.ps1', 'application/package.json', 'application/package-lock.json',
      'application/src/serveur.js', 'application/public/index.html', 'application/scripts/sauvegarde.js', 'application/README.md']) {
      assert.ok(entrees.includes(`${DOSSIER}/${attendu}`), attendu);
    }
  });

  it('should exclure les tests, les dépendances, la configuration locale et les vrais justificatifs', () => {
    for (const entree of entrees) {
      assert.doesNotMatch(entree, /\/(test|node_modules|docs|documents[^/]*|sauvegardes|\.superpowers)\//, entree);
      assert.doesNotMatch(entree, /\.env$/, entree);
    }
  });

  it('should livrer les fichiers Windows au bon format : .cmd en fins de ligne CRLF, .ps1 en UTF-8 avec BOM', () => {
    const cmd = lireDansZip(`${DOSSIER}/Installer.cmd`).toString('utf8');
    assert.ok(cmd.includes('\r\n') && !/[^\r]\n/.test(cmd), 'CRLF partout');
    const ps1 = lireDansZip(`${DOSSIER}/installation/installer.ps1`);
    assert.deepEqual([...ps1.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'BOM UTF-8 : PowerShell 5.1 lit sinon les accents de travers');
  });
});

describe('script d’installation (installation/installer.ps1)', () => {
  it('should être un script PowerShell sans erreur de syntaxe', { skip: process.platform !== 'win32' && 'Windows seulement' }, () => {
    const commande = '$e=$null;$t=$null;[void][System.Management.Automation.Language.Parser]::ParseFile($env:SCRIPT_A_LIRE,[ref]$t,[ref]$e);$e.Count';
    const erreurs = execFileSync('powershell.exe', ['-NoProfile', '-Command', commande], {
      encoding: 'utf8', env: { ...process.env, SCRIPT_A_LIRE: path.join(RACINE_PROJET, 'installation', 'installer.ps1') },
    });
    assert.equal(erreurs.trim(), '0');
  });

  it('should vérifier chaque téléchargement par son empreinte SHA-256', () => {
    const empreintes = [...SCRIPT.matchAll(/Sha256 = '([^']*)'/g)].map((m) => m[1]);
    assert.equal(empreintes.length, 4, 'Node.js, MongoDB, outils MongoDB, Compass');
    for (const empreinte of empreintes) assert.match(empreinte, /^[0-9a-f]{64}$/);
    assert.match(SCRIPT, /Get-FileHash \$fichier -Algorithm SHA256/);
  });

  it('should garder la base fermée au réseau et ouvrir le site au réseau local seulement', () => {
    assert.match(SCRIPT, /bindIp: 127\.0\.0\.1/);
    assert.match(SCRIPT, /-LocalPort \$port -RemoteAddress LocalSubnet/);
    assert.match(SCRIPT, /Set-NetFirewallRule -Group \$GROUPE_BUREAU_A_DISTANCE -RemoteAddress LocalSubnet/);
  });

  it('should écrire des lanceurs .cmd sans parenthèse dans un bloc if (cmd y croit la fin du bloc)', () => {
    const lanceur = SCRIPT.slice(SCRIPT.indexOf("$lanceurRestituer = Join-Path"), SCRIPT.indexOf("-join \"`r`n\")", SCRIPT.indexOf("$lanceurRestituer = Join-Path")));
    const bloc = lanceur.slice(lanceur.indexOf("'if \"%~1\"==\"\" ('") + 1, lanceur.indexOf("')',"));
    assert.ok(bloc.length > 0, 'le bloc if du lanceur de restitution est trouvé');
    for (const ligne of bloc.split('\n').slice(1)) assert.doesNotMatch(ligne, /[()]/, ligne.trim());
  });

  it('should réserver C:\\SuiviBudget au système et aux administrateurs (lanceurs exécutés en SYSTEM, secrets)', () => {
    assert.match(SCRIPT, /icacls \$Racine \/inheritance:r \/grant:r '\*S-1-5-18:\(OI\)\(CI\)F' '\*S-1-5-32-544:\(OI\)\(CI\)F'/);
  });

  it('should faire demander les droits d’administrateur par les raccourcis Sauvegarder et Restituer, et par Installer.cmd', () => {
    assert.match(SCRIPT, /function Entete-Elevation/);
    for (const lanceur of ['$lanceurSauvegarderMaintenant', '$lanceurRestituer']) {
      const debut = SCRIPT.indexOf(`Ecrire-Fichier ${lanceur}`);
      assert.ok(debut > 0 && SCRIPT.slice(debut, debut + 200).includes('Entete-Elevation'), lanceur);
    }
    const cmd = readFileSync(path.join(RACINE_PROJET, 'installation', 'Installer.cmd'), 'utf8');
    assert.match(cmd, /fltmc >nul 2>&1/, 'fltmc ne dépend pas du service Serveur, contrairement à net session');
    assert.doesNotMatch(cmd, /'%~f0'/, 'un chemin avec une apostrophe ne casse pas la relance');
  });

  it('should n’arrêter que le site lors d’une mise à jour, et refuser pendant une sauvegarde ou une restitution', () => {
    assert.doesNotMatch(SCRIPT, /Arreter-Processus-Sous \$Racine 'node\.exe'/, 'pas tous les node.exe du dossier');
    assert.match(SCRIPT, /scripts\\\\\(sauvegarde\|restitution\)\\\.js/);
    assert.match(SCRIPT, /src\\\\serveur\\\.js/);
  });

  it('should chiffrer le certificat exporté en AES et ne pas laisser sa clé privée orpheline', () => {
    assert.match(SCRIPT, /Export-PfxCertificate [^\n]*-CryptoAlgorithmOption AES256_SHA256/);
    assert.match(SCRIPT, /Remove-Item -Path "\$magasin\\\$\(\$certificat\.Thumbprint\)" -DeleteKey/);
  });

  it('should garder base, justificatifs, configuration et sauvegardes lors d’une mise à jour', () => {
    // Seul le dossier application est vidé ; la configuration réutilise secret et certificat existants.
    assert.match(SCRIPT, /Get-ChildItem \$application -Force \| Remove-Item -Recurse -Force/);
    assert.equal((SCRIPT.match(/Remove-Item -Recurse -Force/g) ?? []).length, 1, 'aucun autre dossier n’est vidé');
    assert.match(SCRIPT, /\$secretCookie = \$configuration\['SECRET_COOKIE'\]/);
    assert.match(SCRIPT, /\$motDePassePfx = \$configuration\['HTTPS_PFX_MDP'\]/);
  });
});
