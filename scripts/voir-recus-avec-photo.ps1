# Produit 4 PDF dans postman/sorties/ : sans photo, puis avec photo (A4, 58 mm, 80 mm). Surveillez le terminal du serveur : un
# avertissement « Photo indisponible » signale un problème d'accès à la photo.
$api = 'http://localhost:4000/api/v1'
$dossier = 'postman/sorties'
New-Item -ItemType Directory -Force -Path $dossier | Out-Null
$c = @{ identifiant = 'sgac.demo'; motDePasse = 'Essap@Dev2026' } | ConvertTo-Json
$jeton = (Invoke-RestMethod -Method Post -Uri "$api/auth/connexion" -ContentType 'application/json' -Body $c).jetonAcces
$h = @{ Authorization = "Bearer $jeton" }

# Le premier reçu non annulé dont l'étudiant n'a PAS encore de photo
$liste = (Invoke-RestMethod "$api/recus?limite=100" -Headers $h).donnees | Where-Object { -not $_.annule }
$cible = $null
foreach ($r in $liste) {
    $m = $r.contenu.etudiant.matricule
    $e = (Invoke-RestMethod "$api/etudiants?q=$m&limite=5" -Headers $h).donnees | Where-Object { $_.matricule -eq $m } | Select-Object -First 1
    if ($e -and -not $e.aPhoto) { $cible = @{ recu = $r; etudiant = $e }; break }
}
if (-not $cible) { Write-Host "Aucun étudiant sans photo parmi les reçus : lancez d'abord la collection B6d (elle crée un nouvel étudiant)." -ForegroundColor Yellow; return }
$recu = $cible.recu
Write-Host "Reçu $($recu.numero) - étudiant $($cible.etudiant.matricule)" -ForegroundColor Cyan

Invoke-WebRequest -Method Post -Uri "$api/recus/$($recu.id)/pdf?format=a4" -Headers $h -OutFile "$dossier/photo-1-a4-sans-photo.pdf"
Write-Host "OK  photo-1-a4-sans-photo.pdf" -ForegroundColor Green

# Le champ du formulaire d'envoi de photo est lu dans le code du projet
$champ = (Get-ChildItem src/modules -Recurse -Filter *.controller.ts | Where-Object { $_.FullName -match 'etudiant' } |
    Select-String -Pattern "FileInterceptor\('([^']+)'" | Select-Object -First 1).Matches[0].Groups[1].Value
if (-not $champ) { $champ = 'photo' }
Invoke-RestMethod -Method Put -Uri "$api/etudiants/$($cible.etudiant.id)/photo" -Headers $h -Form @{ $champ = Get-Item 'postman/fichiers-test/photo-test.png' } | Out-Null
Write-Host "OK  photo déposée (champ « $champ »)" -ForegroundColor Green

foreach ($f in 'a4', '58', '80') {
    Invoke-WebRequest -Method Post -Uri "$api/recus/$($recu.id)/pdf?format=$f" -Headers $h -OutFile "$dossier/photo-2-$f-avec-photo.pdf"
    Write-Host "OK  photo-2-$f-avec-photo.pdf" -ForegroundColor Green
}
Invoke-Item $dossier