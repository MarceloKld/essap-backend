# Produit 4 PDF de démonstration dans postman/sorties/ et ouvre le dossier.
$api = 'http://localhost:4000/api/v1'
$dossier = 'postman/sorties'
New-Item -ItemType Directory -Force -Path $dossier | Out-Null
$c = @{ identifiant = 'sgac.demo'; motDePasse = 'Essap@Dev2026' } | ConvertTo-Json
$jeton = (Invoke-RestMethod -Method Post -Uri "$api/auth/connexion" -ContentType 'application/json' -Body $c).jetonAcces
$h = @{ Authorization = "Bearer $jeton" }

$liste = (Invoke-RestMethod "$api/recus?limite=100" -Headers $h).donnees
$neuf = $liste | Where-Object { -not $_.impressions.originalImprime -and -not $_.annule } | Select-Object -First 1
$annule = $liste | Where-Object { $_.annule } | Select-Object -First 1

function Telecharger($recu, $format, $fichier) {
    Invoke-WebRequest -Method Post -Uri "$api/recus/$($recu.id)/pdf?format=$format" -Headers $h -OutFile "$dossier/$fichier"
    Write-Host "OK  $dossier/$fichier  (recu $($recu.numero))" -ForegroundColor Green
}
if ($neuf) {
    Telecharger $neuf 'a4' 'recu-a4-original.pdf'
    Telecharger $neuf '58' 'recu-58mm-duplicata-1.pdf'
    Telecharger $neuf '80' 'recu-80mm-duplicata-2.pdf'
} else { Write-Host "Aucun recu non imprime : lancez d'abord la collection B6d." -ForegroundColor Yellow }
if ($annule) { Telecharger $annule 'a4' 'recu-a4-annule.pdf' } else { Write-Host "Aucun recu annule trouve." -ForegroundColor Yellow }
Invoke-Item $dossier