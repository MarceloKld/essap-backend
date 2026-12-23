# Controle le lien entre un recu remplace et son remplacant, puis produit 6 PDF dans postman/sorties/.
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
Write-Host "Ancien recu $($ancien.numero), remplace par $($ancien.remplacePar.numero)" -ForegroundColor Cyan

Verifier ($ancien.annule -eq $true) "L'ancien recu est annule (son paiement a ete annule par la correction)"
Verifier ($null -ne $nouveau) "Le nouveau recu est dans la liste"
if ($nouveau) {
    Verifier ($nouveau.numero -eq $ancien.remplacePar.numero) "Le numero du nouveau recu est celui annonce par l'ancien"
    Verifier ($nouveau.annule -eq $false) "Le nouveau recu est valide"
    Verifier ($nouveau.remplace.numero -eq $ancien.numero) "Le nouveau recu dit bien qu'il remplace $($ancien.numero)"
    Verifier ($null -eq $nouveau.remplacePar) "Le nouveau recu n'est lui-meme remplace par aucun autre"
}
Verifier ($null -eq $ancien.remplace) "L'ancien recu ne remplace aucun autre recu"

foreach ($f in 'a4', '58', '80') {
    foreach ($qui in @(@('ancien', $ancien), @('nouveau', $nouveau))) {
        if (-not $qui[1]) { continue }
        $fichier = "$dossier/corrige-$($qui[0])-$f.pdf"
        Invoke-WebRequest -Method Post -Uri "$api/recus/$($qui[1].id)/pdf?format=$f" -Headers $h -OutFile $fichier
        $debut = [System.Text.Encoding]::ASCII.GetString((Get-Content $fichier -AsByteStream -TotalCount 4))
        Verifier ($debut -eq '%PDF') "$fichier ($((Get-Item $fichier).Length) octets)"
    }
}
Invoke-Item $dossier