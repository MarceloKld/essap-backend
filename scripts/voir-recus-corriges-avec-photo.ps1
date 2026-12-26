# Depose une photo sur l'etudiant d'un recu corrige (s'il n'en a pas), puis produit les PDF : on doit y voir SA photo.
$api = 'http://localhost:4000/api/v1'
$dossier = 'postman/sorties'
New-Item -ItemType Directory -Force -Path $dossier | Out-Null
$c = @{ identifiant = 'sgac.demo'; motDePasse = 'Essap@Dev2026' } | ConvertTo-Json
$jeton = (Invoke-RestMethod -Method Post -Uri "$api/auth/connexion" -ContentType 'application/json' -Body $c).jetonAcces
$h = @{ Authorization = "Bearer $jeton" }

function Verifier($condition, $texte) {
    if ($condition) { Write-Host "OK  $texte" -ForegroundColor Green } else { Write-Host "ECHEC  $texte" -ForegroundColor Red }
}

$liste = (Invoke-RestMethod "$api/recus?limite=100" -Headers $h).donnees
$ancien = $liste | Where-Object { $_.remplacePar } | Select-Object -First 1
if (-not $ancien) { Write-Host "Aucun recu remplace parmi les 100 derniers : lancez d'abord la collection B8a." -ForegroundColor Yellow; return }
$nouveau = $liste | Where-Object { $_.remplace -and $_.remplace.numero -eq $ancien.numero } | Select-Object -First 1
if (-not $nouveau) { Write-Host "Le nouveau recu n'est pas dans les 100 derniers." -ForegroundColor Yellow; return }

$matricule = $nouveau.contenu.etudiant.matricule
$etudiant = (Invoke-RestMethod "$api/etudiants?q=$matricule&limite=5" -Headers $h).donnees | Where-Object { $_.matricule -eq $matricule } | Select-Object -First 1
if (-not $etudiant) { Write-Host "Etudiant $matricule introuvable." -ForegroundColor Yellow; return }

if ($etudiant.aPhoto) {
    Write-Host "L'etudiant $matricule a deja une photo : on l'utilise." -ForegroundColor Cyan
} else {
    $champ = (Get-ChildItem src/modules -Recurse -Filter *.controller.ts | Where-Object { $_.FullName -match 'etudiant' } |
        Select-String -Pattern "FileInterceptor\('([^']+)'" | Select-Object -First 1).Matches[0].Groups[1].Value
    if (-not $champ) { $champ = 'fichier' }
    $fichier = if (Test-Path 'postman/fichiers-test/anelka.webp') { 'postman/fichiers-test/anelka.webp' } else { 'postman/fichiers-test/photo-test.png' }
    $type = if ($fichier -like '*.webp') { 'image/webp' } elseif ($fichier -like '*.png') { 'image/png' } else { 'image/jpeg' }
    # curl.exe permet de DECLARER le type du fichier (PowerShell l'envoie sans type, et le serveur le refuse)
    $reponse = curl.exe -s -X PUT -H "Authorization: Bearer $jeton" -F "${champ}=@${fichier};type=${type}" "$api/etudiants/$($etudiant.id)/photo"
    $resultat = $null
    try { $resultat = $reponse | ConvertFrom-Json } catch { }
    Verifier ($resultat -and $resultat.aPhoto) "Photo deposee pour $matricule ($fichier)"
    if (-not ($resultat -and $resultat.aPhoto)) { Write-Host $reponse; return }
}

foreach ($f in 'a4', '58') {
    foreach ($qui in @(@('ancien', $ancien), @('nouveau', $nouveau))) {
        $fichier = "$dossier/photo-corrige-$($qui[0])-$f.pdf"
        Invoke-WebRequest -Method Post -Uri "$api/recus/$($qui[1].id)/pdf?format=$f" -Headers $h -OutFile $fichier
        Verifier ((Get-Item $fichier).Length -gt 1500) "$fichier ($((Get-Item $fichier).Length) octets)"
    }
}
Write-Host "Regardez les PDF : la photo doit apparaitre si l'etudiant du recu est $matricule." -ForegroundColor Cyan
Invoke-Item $dossier