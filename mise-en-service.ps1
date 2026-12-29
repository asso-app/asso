# Mise en service sur Supabase (CLI 3.8). À lancer VOUS-MÊME dans PowerShell, depuis le dossier du projet :
#   powershell -ExecutionPolicy Bypass -File .\mise-en-service.ps1 -Ref abcdefghijklmnopqrst -SiteUrl https://compte.github.io/asso
# Les mots de passe et secrets sont tapés ICI, sur votre machine. Relançable sans risque.
param(
  [Parameter(Mandatory)][string]$Ref,        # identifiant du projet (20 lettres)
  [Parameter(Mandatory)][string]$SiteUrl     # adresse du site publié, sans « / » final
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$CLI = 'supabase@3.8.0'
# Pas de fonction intermédiaire : PowerShell 5.1 transmet mal les options (--version, --remote…) à une commande native par @args.
function Etape($t) { Write-Host "`n== $t" -ForegroundColor Cyan }
function Verifier($quoi) { if ($LASTEXITCODE -ne 0) { throw "ÉCHEC : $quoi (code $LASTEXITCODE). Rien de plus n'a été fait : envoyez-moi une capture." } }
function Secret($invite) {
  $s = Read-Host -AsSecureString $invite
  [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
}
if ($Ref -notmatch '^[a-z]{20}$') { throw "L'identifiant du projet doit faire 20 lettres minuscules." }

Etape "1/7 Connexion à Supabase (une page web s'ouvre)"
npx --yes $CLI login; Verifier 'connexion'

Etape "2/7 Mot de passe de la base de données"
$env:SUPABASE_DB_PASSWORD = Secret 'Mot de passe de la base (rien ne s''affiche)'

Etape "3/7 Migrations 0001 à 0019 sur le projet $Ref"
npx --yes $CLI db push --remote=$Ref --yes; Verifier 'migrations'
$env:SUPABASE_DB_PASSWORD = $null

Etape "4/7 Secrets des fonctions"
Write-Host "Collez le « Legacy JWT Secret » (Project Settings > JWT Keys). Rien ne s'affiche pendant la frappe."
$jwt = Secret 'JWT Secret'
if (-not $jwt) { throw 'JWT Secret vide.' }
# ALLOWED_ORIGINS = origine du navigateur : adresse SANS chemin (https://compte.github.io), sinon la connexion des membres est refusée.
$origine = ([Uri]$SiteUrl).GetLeftPart([UriPartial]::Authority)
npx --yes $CLI secrets set "MEMBER_JWT_SECRET=$jwt" "ALLOWED_ORIGINS=$origine" "SITE_URL=$SiteUrl" --remote=$Ref --yes; Verifier 'secrets'
$jwt = $null

Etape "5/7 Déploiement des fonctions"
npx --yes $CLI functions deploy member-login inviter-admin --remote=$Ref --no-verify-jwt --use-api --yes; Verifier 'fonctions'

Etape "6/7 Clé publique et construction du site"
$brut = (npx --yes $CLI projects api-keys --remote=$Ref -o json) -join "`n"
$anon = $null
try {
  $cles = $brut | ConvertFrom-Json
  $liste = if ($cles -is [array]) { $cles } else { @($cles) }
  $anon = ($liste | Where-Object { $_.name -eq 'anon' -or $_.type -eq 'publishable' } | Select-Object -First 1).api_key
} catch { }
if (-not $anon) {
  Write-Host "Clé publique non lue automatiquement. Dans Supabase : Project Settings > API Keys, copiez la clé « anon » (ou « publishable » : sb_publishable_…). Elle est publique."
  $anon = (Read-Host 'Clé publique').Trim()
}
if (-not $anon) { throw 'Clé publique manquante.' }
Set-Content -Encoding utf8 .env.production.local "VITE_SUPABASE_URL=https://$Ref.supabase.co`nVITE_SUPABASE_ANON_KEY=$anon"
$env:VITE_BASE = ([Uri]$SiteUrl).AbsolutePath.TrimEnd('/') + '/'
npm run build; Verifier 'construction du site'

Etape "7/7 Vérification de ce qui est en place sur le projet"
Write-Host '--- Migrations'; npx --yes $CLI migration list --remote=$Ref
Write-Host '--- Secrets (noms seulement)'; npx --yes $CLI secrets list --remote=$Ref
Write-Host '--- Fonctions'; npx --yes $CLI functions list --remote=$Ref

Write-Host "`nTerminé. Envoyez-moi une capture de cette dernière partie." -ForegroundColor Green
