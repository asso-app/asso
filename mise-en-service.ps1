# Mise en service sur Supabase. À lancer VOUS-MÊME dans PowerShell, depuis le dossier du projet :
#   .\mise-en-service.ps1 -Ref abcdefghijklmnop -SiteUrl https://mon-site.exemple
# Les mots de passe et secrets sont tapés ICI, sur votre machine : ils ne passent par aucune autre personne.
param(
  [Parameter(Mandatory)][string]$Ref,        # « Reference ID » du projet (Project Settings > General)
  [Parameter(Mandatory)][string]$SiteUrl     # adresse où l'appli sera publiée, ex. https://asso.netlify.app (sans / final)
)
$ErrorActionPreference = 'Stop'
$supabase = { npx --yes supabase@latest @args }
function Etape($t) { Write-Host "`n== $t" -ForegroundColor Cyan }
function Verifier { if ($LASTEXITCODE -ne 0) { throw "Étape échouée (code $LASTEXITCODE). Rien de plus n'a été fait." } }

Etape "1/6 Connexion à Supabase (une page web s'ouvre)"
& $supabase login; Verifier

Etape "2/6 Liaison au projet (mot de passe de la base demandé)"
& $supabase link --project-ref $Ref; Verifier

Etape "3/6 Migrations 0001 à 0019"
& $supabase db push; Verifier

Etape "4/6 Secrets des fonctions"
Write-Host "Collez le « JWT Secret » : Project Settings > API (ou JWT Keys) > JWT Secret (Legacy). Rien ne s'affiche pendant la frappe."
$sec = Read-Host -AsSecureString 'JWT Secret'
$jwt = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
if (-not $jwt) { throw 'JWT Secret vide.' }
& $supabase secrets set "MEMBER_JWT_SECRET=$jwt" "ALLOWED_ORIGINS=$SiteUrl" "SITE_URL=$SiteUrl" --project-ref $Ref; Verifier
$jwt = $null

Etape "5/6 Déploiement des fonctions"
& $supabase functions deploy member-login --project-ref $Ref --no-verify-jwt; Verifier
& $supabase functions deploy inviter-admin --project-ref $Ref --no-verify-jwt; Verifier

Etape "6/6 Réglages de l'appli et construction du site"
$cles = & $supabase projects api-keys --project-ref $Ref -o json | ConvertFrom-Json; Verifier
$anon = ($cles | Where-Object { $_.name -eq 'anon' } | Select-Object -First 1).api_key
if (-not $anon) { $anon = ($cles | Where-Object { $_.type -eq 'publishable' } | Select-Object -First 1).api_key }
if (-not $anon) { throw "Clé publique introuvable : copiez-la depuis Project Settings > API." }
Set-Content -Encoding utf8 .env.production.local "VITE_SUPABASE_URL=https://$Ref.supabase.co`nVITE_SUPABASE_ANON_KEY=$anon"
npm run build; Verifier

Write-Host "`nTerminé. Le dossier 'dist' est le site à publier à l'adresse $SiteUrl." -ForegroundColor Green
Write-Host "Ensuite : Authentication > URL Configuration : Site URL = $SiteUrl."
Write-Host "Puis ouvrez le site, créez votre compte, et dites-le moi : on vous déclare super-admin."
