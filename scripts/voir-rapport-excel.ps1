# Télécharge le rapport du mois en Excel dans postman/sorties/ et l'ouvre.
$api = 'http://localhost:4000/api/v1'
$dossier = 'postman/sorties'
New-Item -ItemType Directory -Force -Path $dossier | Out-Null
$c = @{ identifiant = 'sgac.demo'; motDePasse = 'Essap@Dev2026' } | ConvertTo-Json
$jeton = (Invoke-RestMethod -Method Post -Uri "$api/auth/connexion" -ContentType 'application/json' -Body $c).jetonAcces
$h = @{ Authorization = "Bearer $jeton" }
$mois = (Get-Date).ToString('yyyy-MM')
Invoke-WebRequest -Uri "$api/rapports/mensuel/excel?mois=$mois" -Headers $h -OutFile "$dossier/rapport-mensuel.xlsx"
Write-Host "OK  $dossier/rapport-mensuel.xlsx" -ForegroundColor Green
Invoke-Item "$dossier/rapport-mensuel.xlsx"