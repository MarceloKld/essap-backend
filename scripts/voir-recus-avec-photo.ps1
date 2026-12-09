# Produit des PDF dans postman/sorties/ : sans photo, puis avec photo (A4, 58 mm, 80 mm).
# Surveillez le terminal du serveur : un avertissement « Photo indisponible » signale un problème d'accès à la photo.
$api = 'http://localhost:4000/api/v1'
$dossier = 'postman/sorties'
New-Item -ItemType Directory -Force -Path $dossier | Out-Null
$c = @{ identifiant = 'sgac.demo'; motDePasse = 'Essap@Dev2026' } | ConvertTo-Json
$jeton = (Invoke-RestMethod -Method Post -Uri "$api/auth/connexion" -ContentType 'application/json' -Body $c).jetonAcces
$h = @{ Authorization = "Bearer $jeton" }

function Trouver-Etudiant($matricule) {
    (Invoke-RestMethod "$api/etudiants?q=$matricule&limite=5" -Headers $h).donnees | Where-Object { $_.matricule -eq $matricule } | Select-Object -First 1
}

$liste = (Invoke-RestMethod "$api/recus?limite=100" -Headers $h).donnees | Where-Object { -not $_.annule } | Select-Object -First 30
if (-not $liste) { Write-Host "Aucun recu : lancez d'abord la collection B6d." -ForegroundColor Yellow; return }

# Le premier reçu dont l'étudiant n'a PAS encore de photo ; sinon le premier reçu (la photo est alors déjà là)
$cible = $null
foreach ($r in $liste) {
    $e = Trouver-Etudiant $r.contenu.etudiant.matricule
    if ($e -and -not $e.aPhoto) { $cible = @{ recu = $r; etudiant = $e }; break }
}
$aDejaPhoto = $false
if (-not $cible) {
    $r = $liste | Select-Object -First 1
    $cible = @{ recu = $r; etudiant = (Trouver-Etudiant $r.contenu.etudiant.matricule) }
    $aDejaPhoto = $true
}
$recu = $cible.recu
Write-Host "Recu $($recu.numero) - etudiant $($cible.etudiant.matricule)" -ForegroundColor Cyan

if (-not $aDejaPhoto) {
    Invoke-WebRequest -Method Post -Uri "$api/recus/$($recu.id)/pdf?format=a4" -Headers $h -OutFile "$dossier/photo-1-a4-sans-photo.pdf"
    Write-Host "OK  photo-1-a4-sans-photo.pdf" -ForegroundColor Green

    # Le champ du formulaire d'envoi de photo est lu dans le code du projet
    $champ = (Get-ChildItem src/modules -Recurse -Filter *.controller.ts | Where-Object { $_.FullName -match 'etudiant' } |
        Select-String -Pattern "FileInterceptor\('([^']+)'" | Select-Object -First 1).Matches[0].Groups[1].Value
    if (-not $champ) { $champ = 'fichier' }
    $fichier = if (Test-Path 'postman/fichiers-test/anelka.webp') { 'postman/fichiers-test/anelka.webp' } else { 'postman/fichiers-test/photo-test.png' }
    $type = if ($fichier -like '*.webp') { 'image/webp' } elseif ($fichier -like '*.png') { 'image/png' } else { 'image/jpeg' }

    # curl.exe permet de DÉCLARER le type du fichier (PowerShell l'envoie sans type, et le serveur le refuse)
    $reponse = curl.exe -s -X PUT -H "Authorization: Bearer $jeton" -F "${champ}=@${fichier};type=${type}" "$api/etudiants/$($cible.etudiant.id)/photo"
    $resultat = $null
    try { $resultat = $reponse | ConvertFrom-Json } catch { }
    if ($resultat -and $resultat.aPhoto) { Write-Host "OK  photo deposee ($fichier, type $type)" -ForegroundColor Green }
    else { Write-Host "ECHEC du depot de la photo : $reponse" -ForegroundColor Red; return }
}

foreach ($f in 'a4', '58', '80') {
    Invoke-WebRequest -Method Post -Uri "$api/recus/$($recu.id)/pdf?format=$f" -Headers $h -OutFile "$dossier/photo-2-$f-avec-photo.pdf"
    Write-Host "OK  photo-2-$f-avec-photo.pdf" -ForegroundColor Green
}
Invoke-Item $dossier