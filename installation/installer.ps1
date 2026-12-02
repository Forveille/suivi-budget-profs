<#
  Installation (ou mise à jour) du site « Suivi budget » sur l'ordinateur de l'école.

  Lancé par Installer.cmd (droits d'administrateur). Tout va dans C:\SuiviBudget :
    application\   le site (remplacé à chaque mise à jour)
    outils\        Node.js, MongoDB, outils de sauvegarde (téléchargés, versions figées, empreintes vérifiées)
    donnees\       la base et les justificatifs (jamais touchés par une mise à jour)
    sauvegardes\   une sauvegarde par jour
    certificat\    le certificat HTTPS (site.pfx) et sa partie publique (suivi-budget.cer)
    config\        site.env (configuration du site) et mongod.cfg (configuration de la base)
    lanceurs\      les petits fichiers que lancent les tâches planifiées
    journaux\      ce que racontent la base, le site et les sauvegardes

  -Essai : déroulé sans droits d'administrateur, pour vérifier le script sur un autre poste
  (pas de pare-feu, de tâches planifiées, de Bureau à distance ni de Compass ; base et site
  lancés directement ; certificat dans le magasin de l'utilisateur).
#>
param(
  [string]$Racine = 'C:\SuiviBudget',
  [switch]$Essai,
  [int]$PortHttps = 443,
  [int]$PortHttp = 80,
  [int]$PortBase = 27018
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue' # Invoke-WebRequest est des dizaines de fois plus lent avec la barre
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# ---------------------------------------------------------------- Versions figées (publiées depuis au moins deux semaines)

$NODE = @{
  Nom = 'node-v22.23.5-win-x64'
  Url = 'https://nodejs.org/dist/v22.23.5/node-v22.23.5-win-x64.zip'
  Sha256 = '4a191082e9706866830379d577d2cc8a50c776fcd9436a8d061b063ed0d9a0e3'
}
$MONGODB = @{
  Nom = 'mongodb-win32-x86_64-windows-7.0.48'
  Url = 'https://fastdl.mongodb.org/windows/mongodb-windows-x86_64-7.0.48.zip'
  Sha256 = '7f2e23e8bdd794fc89179d3e683726e75949020b3e690727a2faf1859df773ac'
}
$OUTILS_MONGODB = @{
  Nom = 'mongodb-database-tools-windows-x86_64-100.20.1'
  Url = 'https://fastdl.mongodb.org/tools/db/mongodb-database-tools-windows-x86_64-100.20.1.zip'
  Sha256 = '5a1a8aa2c87ca0685ffdcad403601b110d495d44afe579473b8f75ec46621c80'
}
$COMPASS = @{
  Nom = 'mongodb-compass-1.53.2-win32-x64.msi'
  Url = 'https://github.com/mongodb-js/compass/releases/download/v1.53.2/mongodb-compass-1.53.2-win32-x64.msi'
  Sha256 = 'd837afaf916809c777ac01ddbb1640d3231b8ced585a9437e5253675f0cf5025'
}

$NOM_BASE = 'suivi-budget-profs'
$PREFIXE_TACHES = 'Suivi budget'
$GROUPE_PARE_FEU = 'Suivi budget'
$GROUPE_BUREAU_A_DISTANCE = '@FirewallAPI.dll,-28752' # nom du groupe « Bureau à distance », quelle que soit la langue

# ---------------------------------------------------------------- Petits outils

function Ecrire-Etape([string]$texte) { Write-Host ''; Write-Host "==> $texte" -ForegroundColor Cyan }
function Ecrire-Info([string]$texte) { Write-Host "    $texte" }
function Ecrire-Attention([string]$texte) { Write-Host "    ATTENTION : $texte" -ForegroundColor Yellow }

function Ecrire-Fichier([string]$chemin, [string]$contenu) {
  # UTF-8 sans BOM : dotenv et mongod lisent mal un BOM en tête de fichier.
  [IO.File]::WriteAllText($chemin, $contenu, (New-Object Text.UTF8Encoding($false)))
}

function Nouveau-Secret([int]$octets) {
  $tampon = New-Object byte[] $octets
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($tampon)
  return -join ($tampon | ForEach-Object { $_.ToString('x2') })
}

function Telecharger($outil, [string]$dossier) {
  $fichier = Join-Path $dossier ([IO.Path]::GetFileName($outil.Url))
  if ((Test-Path $fichier) -and ((Get-FileHash $fichier -Algorithm SHA256).Hash -eq $outil.Sha256)) {
    Ecrire-Info "Déjà téléchargé : $([IO.Path]::GetFileName($fichier))"
    return $fichier
  }
  Ecrire-Info "Téléchargement de $($outil.Url)…"
  Invoke-WebRequest -Uri $outil.Url -OutFile $fichier -UseBasicParsing
  $empreinte = (Get-FileHash $fichier -Algorithm SHA256).Hash
  if ($empreinte -ne $outil.Sha256) {
    Remove-Item $fichier -Force
    throw "Le fichier téléchargé $([IO.Path]::GetFileName($fichier)) n'a pas l'empreinte attendue : il est peut-être abîmé ou falsifié. Relancez l'installation ; si cela recommence, ne continuez pas."
  }
  return $fichier
}

function Deballer($outil, [string]$telechargements, [string]$outils) {
  $destination = Join-Path $outils $outil.Nom
  if (Test-Path $destination) { Ecrire-Info "Déjà en place : $($outil.Nom)"; return $destination }
  $archive = Telecharger $outil $telechargements
  $temporaire = Join-Path $outils "_deballage-$($outil.Nom)"
  if (Test-Path $temporaire) { Remove-Item $temporaire -Recurse -Force }
  New-Item -ItemType Directory -Force -Path $temporaire | Out-Null
  # Le tar de Windows plutôt qu'Expand-Archive : bien plus rapide sur les gros zips, et sans souci de chemins longs.
  & "$env:SystemRoot\System32\tar.exe" -x -f $archive -C $temporaire
  if ($LASTEXITCODE -ne 0) { throw "Impossible de décompresser $([IO.Path]::GetFileName($archive))." }
  # Chaque zip contient un dossier unique : on le met à sa place définitive.
  $interieur = Get-ChildItem $temporaire -Directory | Select-Object -First 1
  Move-Item $interieur.FullName $destination
  Remove-Item $temporaire -Recurse -Force
  return $destination
}

function Lire-Env([string]$chemin) {
  $valeurs = @{}
  if (Test-Path $chemin) {
    foreach ($ligne in [IO.File]::ReadAllLines($chemin)) {
      if ($ligne -match '^\s*([A-Z_]+)\s*=(.*)$') { $valeurs[$Matches[1]] = $Matches[2] }
    }
  }
  return $valeurs
}

# Les node.exe de l'installation dont la ligne de commande correspond au motif (le site, une sauvegarde…).
function Processus-Node-Sous([string]$dossier, [string]$motif) {
  Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
    Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($dossier, [StringComparison]::OrdinalIgnoreCase) -and $_.CommandLine -match $motif }
}

# En tête des lanceurs de la gestionnaire : se relancer avec les droits d'administrateur
# (C:\SuiviBudget n'est modifiable que par eux). Pas de bloc « if ( … ) » : cmd s'y perd avec les parenthèses.
function Entete-Elevation {
  if ($Essai) { return @() }
  return @(
    'fltmc >nul 2>&1',
    'if not errorlevel 1 goto :droits',
    'set "LANCEUR=%~f0"',
    'set "ARGUMENT=%~1"',
    'powershell -NoProfile -Command "Start-Process -FilePath $env:LANCEUR -ArgumentList ([char]34 + $env:ARGUMENT + [char]34) -Verb RunAs"',
    'exit /b',
    ':droits'
  )
}

function Attendre-Site([int]$port, [int]$secondes) {
  for ($i = 0; $i -lt $secondes; $i++) {
    $code = & curl.exe -k -s -o NUL -w '%{http_code}' "https://localhost:$port/"
    if ($code -match '^[23]') { return $true }
    Start-Sleep -Seconds 1
  }
  return $false
}

# ---------------------------------------------------------------- Déroulé

try {
  Write-Host ''
  Write-Host '  Installation du site « Suivi budget » de l''école' -ForegroundColor Green
  if ($Essai) { Write-Host '  (mode essai : sans droits d''administrateur)' -ForegroundColor Yellow }

  if (-not $Essai) {
    $estAdministrateur = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    if (-not $estAdministrateur) { throw 'Ce script doit être lancé avec les droits d''administrateur : double-cliquez sur Installer.cmd et acceptez la demande de Windows.' }
  }

  $source = Join-Path (Split-Path -Parent $PSScriptRoot) 'application'
  if (-not (Test-Path (Join-Path $source 'package.json'))) { throw "Le dossier « application » est introuvable à côté du dossier « installation » ($source) : dézippez toute la boîte à outils avant de lancer Installer.cmd." }

  $dossiers = @{}
  foreach ($nom in 'application', 'outils', 'telechargements', 'donnees\base', 'donnees\documents', 'sauvegardes', 'certificat', 'config', 'lanceurs', 'journaux') {
    $chemin = Join-Path $Racine $nom
    New-Item -ItemType Directory -Force -Path $chemin | Out-Null
    $dossiers[$nom] = $chemin
  }
  if (-not $Essai) {
    # Réservé au système et aux administrateurs : les lanceurs tournent en SYSTEM, la configuration contient les secrets.
    & icacls $Racine /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Impossible de protéger le dossier $Racine (icacls)." }
  }
  $miseAJour = Test-Path (Join-Path $dossiers['config'] 'site.env')
  if ($miseAJour) { Ecrire-Info 'Installation existante trouvée : c''est une mise à jour. La base, les justificatifs, le secret des sessions, le certificat et les sauvegardes sont gardés.' }
  if (Processus-Node-Sous $Racine 'scripts\\(sauvegarde|restitution)\.js') {
    throw 'Une sauvegarde ou une restitution est en cours : attendez qu''elle se termine, puis relancez Installer.cmd.'
  }

  # 1. Les outils
  Ecrire-Etape 'Outils : Node.js, MongoDB, outils de sauvegarde'
  $node = Deballer $NODE $dossiers['telechargements'] $dossiers['outils']
  $mongodb = Deballer $MONGODB $dossiers['telechargements'] $dossiers['outils']
  $outilsMongo = Join-Path (Deballer $OUTILS_MONGODB $dossiers['telechargements'] $dossiers['outils']) 'bin'

  # 2. Le site
  Ecrire-Etape 'Site : copie et installation des dépendances'
  # Mise à jour : on arrête le site, et seulement lui (jamais une sauvegarde ou une restitution).
  if (-not $Essai) { Stop-ScheduledTask -TaskName "$PREFIXE_TACHES - Site" -ErrorAction SilentlyContinue }
  Processus-Node-Sous $Racine 'src\\serveur\.js' | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
  $application = $dossiers['application']
  Get-ChildItem $application -Force | Remove-Item -Recurse -Force
  Copy-Item -Path (Join-Path $source '*') -Destination $application -Recurse -Force
  $env:Path = "$node;$env:Path"
  Push-Location $application
  try {
    & (Join-Path $node 'npm.cmd') ci --omit=dev --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'L''installation des dépendances du site (npm ci) a échoué : vérifiez l''accès à Internet et relancez.' }
  } finally { Pop-Location }

  # 3. Le certificat HTTPS
  Ecrire-Etape 'Certificat HTTPS'
  $pfx = Join-Path $dossiers['certificat'] 'site.pfx'
  $cer = Join-Path $dossiers['certificat'] 'suivi-budget.cer'
  $configuration = Lire-Env (Join-Path $dossiers['config'] 'site.env')
  $motDePassePfx = $configuration['HTTPS_PFX_MDP']
  if (-not (Test-Path $pfx) -or -not $motDePassePfx) {
    $motDePassePfx = Nouveau-Secret 24
    $noms = @($env:COMPUTERNAME, 'localhost')
    $adresses = @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
      Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | ForEach-Object { $_.IPAddress })
    $san = (@($noms | ForEach-Object { "DNS=$_" }) + @($adresses | ForEach-Object { "IPAddress=$_" })) -join '&'
    $magasin = if ($Essai) { 'Cert:\CurrentUser\My' } else { 'Cert:\LocalMachine\My' }
    $certificat = New-SelfSignedCertificate -Subject "CN=$($env:COMPUTERNAME)" -FriendlyName 'Suivi budget (site de l''école)' `
      -TextExtension @("2.5.29.17={text}$san") -CertStoreLocation $magasin -NotAfter (Get-Date).AddYears(10) `
      -KeyExportPolicy Exportable -KeyAlgorithm RSA -KeyLength 2048
    Export-PfxCertificate -Cert $certificat -FilePath $pfx -CryptoAlgorithmOption AES256_SHA256 -Password (ConvertTo-SecureString -String $motDePassePfx -Force -AsPlainText) | Out-Null
    Export-Certificate -Cert $certificat -FilePath $cer | Out-Null
    Remove-Item -Path "$magasin\$($certificat.Thumbprint)" -DeleteKey
    if (-not $Essai) {
      # Ce poste fait confiance à son propre certificat : pas d'avertissement dans son navigateur.
      Import-Certificate -FilePath $cer -CertStoreLocation 'Cert:\LocalMachine\Root' | Out-Null
    }
    Ecrire-Info "Certificat créé pour : $(($noms + $adresses) -join ', ')"
  } else {
    Ecrire-Info 'Certificat existant gardé.'
  }

  # 4. La configuration
  Ecrire-Etape 'Configuration'
  $secretCookie = $configuration['SECRET_COOKIE']
  if (-not $secretCookie) { $secretCookie = Nouveau-Secret 32 }
  $lignesEnv = @(
    '# Configuration du site sur l''ordinateur de l''école (écrite par l''installation ; gardée lors des mises à jour).',
    'HOTE=0.0.0.0',
    "PORT=$PortHttps",
    "PORT_REDIRECTION_HTTP=$PortHttp",
    "HTTPS_PFX=$pfx",
    "HTTPS_PFX_MDP=$motDePassePfx",
    'COOKIE_SECURE=true',
    "SECRET_COOKIE=$secretCookie",
    "MONGO_URI=mongodb://127.0.0.1:$PortBase/?directConnection=true",
    "MONGO_BASE=$NOM_BASE",
    "DOCUMENTS_DIR=$($dossiers['donnees\documents'])",
    "SAUVEGARDE_DIR=$($dossiers['sauvegardes'])",
    "MONGO_OUTILS_DIR=$outilsMongo"
  ) -join "`r`n"
  $fichierEnv = Join-Path $dossiers['config'] 'site.env'
  Ecrire-Fichier $fichierEnv ($lignesEnv + "`r`n")
  # La base n'écoute que sur cette machine : elle n'a pas de mot de passe, le réseau ne doit jamais la voir.
  $mongodCfg = Join-Path $dossiers['config'] 'mongod.cfg'
  Ecrire-Fichier $mongodCfg (@(
    'storage:',
    "  dbPath: `"$($dossiers['donnees\base'].Replace('\', '/'))`"",
    'net:',
    '  bindIp: 127.0.0.1',
    "  port: $PortBase",
    'systemLog:',
    '  destination: file',
    "  path: `"$((Join-Path $dossiers['journaux'] 'base.log').Replace('\', '/'))`"",
    '  logAppend: true'
  ) -join "`r`n")

  # 5. Les lanceurs
  $nodeExe = Join-Path $node 'node.exe'
  $lanceurBase = Join-Path $dossiers['lanceurs'] 'base.cmd'
  $lanceurSite = Join-Path $dossiers['lanceurs'] 'site.cmd'
  $lanceurSauvegarde = Join-Path $dossiers['lanceurs'] 'sauvegarde.cmd'
  Ecrire-Fichier $lanceurBase "@echo off`r`n`"$(Join-Path $mongodb 'bin\mongod.exe')`" --config `"$mongodCfg`"`r`n"
  Ecrire-Fichier $lanceurSite "@echo off`r`nset DOTENV_CONFIG_PATH=$fichierEnv`r`ncd /d `"$application`"`r`n`"$nodeExe`" src\serveur.js >> `"$(Join-Path $dossiers['journaux'] 'site.log')`" 2>&1`r`n"
  Ecrire-Fichier $lanceurSauvegarde "@echo off`r`nset DOTENV_CONFIG_PATH=$fichierEnv`r`ncd /d `"$application`"`r`n`"$nodeExe`" scripts\sauvegarde.js >> `"$(Join-Path $dossiers['journaux'] 'sauvegarde.log')`" 2>&1`r`n"
  # Pour la gestionnaire (raccourcis du bureau) : la fenêtre montre le résultat et attend une touche.
  $lanceurSauvegarderMaintenant = Join-Path $dossiers['lanceurs'] 'sauvegarder-maintenant.cmd'
  Ecrire-Fichier $lanceurSauvegarderMaintenant ((@('@echo off', 'chcp 65001 >nul') + (Entete-Elevation) + @(
    "set DOTENV_CONFIG_PATH=$fichierEnv",
    "cd /d `"$application`"",
    "`"$nodeExe`" scripts\sauvegarde.js",
    'echo.',
    'pause'
  )) -join "`r`n")
  # Restituer : on glisse le dossier d'une sauvegarde sur ce fichier (ou sur son raccourci).
  # Pas de parenthèse dans le bloc « if ( … ) » : cmd la prendrait pour la fin du bloc.
  $lanceurRestituer = Join-Path $dossiers['lanceurs'] 'restituer.cmd'
  $dossierSauvegardes = $dossiers['sauvegardes']
  Ecrire-Fichier $lanceurRestituer ((@('@echo off', 'chcp 65001 >nul') + (Entete-Elevation) + @(
    'if "%~1"=="" (',
    "  echo Glissez sur ce raccourci le dossier d'une sauvegarde, pris dans $dossierSauvegardes",
    '  pause',
    '  exit /b',
    ')',
    "set DOTENV_CONFIG_PATH=$fichierEnv",
    "cd /d `"$application`"",
    "`"$nodeExe`" scripts\restitution.js `"%~1`"",
    'echo.',
    'pause'
  )) -join "`r`n")

  if ($Essai) {
    # 6. (essai) Base et site lancés directement, sans tâches planifiées
    Ecrire-Etape 'Démarrage de la base et du site (essai)'
    if (-not (Get-CimInstance Win32_Process -Filter "Name = 'mongod.exe'" | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($Racine, [StringComparison]::OrdinalIgnoreCase) })) {
      Start-Process -FilePath $lanceurBase -WindowStyle Hidden
    }
    Start-Process -FilePath $lanceurSite -WindowStyle Hidden
  } else {
    # 6. Démarrage automatique à l'allumage, même sans session ouverte
    Ecrire-Etape 'Démarrage automatique (tâches planifiées)'
    $reglages = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) `
      -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
    $systeme = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
    $auDemarrage = New-ScheduledTaskTrigger -AtStartup
    Register-ScheduledTask -TaskName "$PREFIXE_TACHES - Base" -Action (New-ScheduledTaskAction -Execute $lanceurBase) `
      -Trigger $auDemarrage -Settings $reglages -Principal $systeme -Force | Out-Null
    $siteApresBase = New-ScheduledTaskTrigger -AtStartup
    $siteApresBase.Delay = 'PT30S'
    Register-ScheduledTask -TaskName "$PREFIXE_TACHES - Site" -Action (New-ScheduledTaskAction -Execute $lanceurSite) `
      -Trigger $siteApresBase -Settings $reglages -Principal $systeme -Force | Out-Null
    Register-ScheduledTask -TaskName "$PREFIXE_TACHES - Sauvegarde" -Action (New-ScheduledTaskAction -Execute $lanceurSauvegarde) `
      -Trigger (New-ScheduledTaskTrigger -Daily -At '12:30') -Settings $reglages -Principal $systeme -Force | Out-Null
    Ecrire-Info 'La base et le site démarrent à l''allumage ; une sauvegarde est faite chaque jour à 12 h 30 (ou dès que le PC est allumé).'

    # 7. Pare-feu : le site, depuis le réseau de l'école seulement
    Ecrire-Etape 'Pare-feu'
    Get-NetFirewallRule -Group $GROUPE_PARE_FEU -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    foreach ($port in $PortHttps, $PortHttp) {
      New-NetFirewallRule -DisplayName "$GROUPE_PARE_FEU - port $port" -Group $GROUPE_PARE_FEU -Direction Inbound -Protocol TCP `
        -LocalPort $port -RemoteAddress LocalSubnet -Action Allow -Profile Any | Out-Null
    }
    Ecrire-Info "Ports $PortHttps et $PortHttp ouverts au réseau local seulement. La base ($PortBase) reste fermée."

    # 8. Bureau à distance
    Ecrire-Etape 'Bureau à distance'
    $systemeWindows = Get-CimInstance Win32_OperatingSystem
    $famille = @(98, 99, 100, 101) -contains [int]$systemeWindows.OperatingSystemSKU
    if ($famille) {
      Ecrire-Attention "$($systemeWindows.Caption) ne permet pas d'ouvrir ce PC à distance (il faut l'édition Professionnel ou Éducation). Le reste de l'installation n'est pas concerné."
    } else {
      Set-ItemProperty -Path 'HKLM:\System\CurrentControlSet\Control\Terminal Server' -Name 'fDenyTSConnections' -Value 0
      Set-ItemProperty -Path 'HKLM:\System\CurrentControlSet\Control\Terminal Server\WinStations\RDP-Tcp' -Name 'UserAuthentication' -Value 1
      Enable-NetFirewallRule -Group $GROUPE_BUREAU_A_DISTANCE
      Set-NetFirewallRule -Group $GROUPE_BUREAU_A_DISTANCE -RemoteAddress LocalSubnet
      Ecrire-Info "Activé, depuis le réseau local seulement. Depuis un autre poste : « Connexion Bureau à distance », puis $($env:COMPUTERNAME)."
    }

    # 9. Compass
    Ecrire-Etape 'Compass (consulter et modifier la base)'
    $msi = Telecharger $COMPASS $dossiers['telechargements']
    $installation = Start-Process -FilePath 'msiexec.exe' -ArgumentList @('/i', "`"$msi`"", '/qn', '/norestart') -Wait -PassThru
    if ($installation.ExitCode -ne 0 -and $installation.ExitCode -ne 3010) { Ecrire-Attention "Compass ne s'est pas installé (code $($installation.ExitCode)). Le site n'est pas concerné." }

    Ecrire-Etape 'Démarrage'
    Start-ScheduledTask -TaskName "$PREFIXE_TACHES - Base"
    Start-Sleep -Seconds 5
    Start-ScheduledTask -TaskName "$PREFIXE_TACHES - Site"
  }

  # 10. Raccourcis
  $bureau = if ($Essai) { $dossiers['lanceurs'] } else { [Environment]::GetFolderPath('CommonDesktopDirectory') }
  $adresse = if ($PortHttps -eq 443) { "https://$($env:COMPUTERNAME)" } else { "https://$($env:COMPUTERNAME):$PortHttps" }
  Ecrire-Fichier (Join-Path $bureau 'Suivi budget (site).url') "[InternetShortcut]`r`nURL=$adresse/`r`n"
  $coquille = New-Object -ComObject WScript.Shell
  $raccourci = $coquille.CreateShortcut((Join-Path $bureau 'Suivi budget - Sauvegarder maintenant.lnk'))
  $raccourci.TargetPath = $lanceurSauvegarderMaintenant
  $raccourci.WorkingDirectory = $dossiers['lanceurs']
  $raccourci.Save()
  $raccourci = $coquille.CreateShortcut((Join-Path $bureau 'Suivi budget - Restituer une sauvegarde.lnk'))
  $raccourci.TargetPath = $lanceurRestituer
  $raccourci.WorkingDirectory = $dossiers['lanceurs']
  $raccourci.Save()
  if (-not $Essai) {
    $compassExe = @("$env:ProgramFiles\MongoDB Compass\MongoDBCompass.exe", "${env:ProgramFiles(x86)}\MongoDB Compass\MongoDBCompass.exe") |
      Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
    if (-not $compassExe) {
      $compassExe = Get-ChildItem -Path $env:ProgramFiles, "$env:LOCALAPPDATA\Programs", $env:LOCALAPPDATA -Filter 'MongoDBCompass.exe' -Recurse -Depth 2 -ErrorAction SilentlyContinue |
        Select-Object -First 1 -ExpandProperty FullName
    }
    if ($compassExe) {
      $raccourci = $coquille.CreateShortcut((Join-Path $bureau 'Suivi budget - Consulter la base.lnk'))
      $raccourci.TargetPath = $compassExe
      $raccourci.Arguments = "mongodb://127.0.0.1:$PortBase/?directConnection=true"
      $raccourci.Save()
    }
  }

  # 11. Vérification
  Ecrire-Etape 'Vérification'
  if (Attendre-Site $PortHttps 90) {
    Ecrire-Info "Le site répond sur $adresse"
  } else {
    Ecrire-Attention "Le site ne répond pas encore. Regardez $(Join-Path $dossiers['journaux'] 'site.log') et $(Join-Path $dossiers['journaux'] 'base.log'), ou redémarrez le PC."
  }

  $resume = @(
    'Installation terminée.',
    '',
    "Adresse à donner aux professeurs : $adresse",
    "  (si le nom ne répond pas sur un poste : $(@(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | ForEach-Object { "https://$($_.IPAddress)$(if ($PortHttps -ne 443) { ":$PortHttps" })" }) -join ' ou '))",
    "  (depuis un poste de l'école ; la première fois, le navigateur avertit : voir le README, « Installer sur l'ordinateur de l'école »)",
    "Certificat à installer sur les postes pour supprimer l'avertissement (facultatif) : $cer",
    "Données : $($dossiers['donnees\base']) et $($dossiers['donnees\documents'])",
    "Sauvegardes (chaque jour) : $($dossiers['sauvegardes'])  -> copiez-les régulièrement sur une clé USB",
    "Journaux : $($dossiers['journaux'])"
  )
  Ecrire-Fichier (Join-Path $Racine 'LISEZ-MOI-installation.txt') (($resume -join "`r`n") + "`r`n")
  Write-Host ''
  $resume | ForEach-Object { Write-Host "  $_" -ForegroundColor Green }
  if (-not $miseAJour -and -not $Essai) { Start-Process $adresse }
} catch {
  Write-Host ''
  Write-Host "  L'installation s'est arrêtée : $($_.Exception.Message)" -ForegroundColor Red
  Write-Host '  Rien n''est perdu : corrigez le problème indiqué et relancez Installer.cmd.' -ForegroundColor Red
  exit 1
}
