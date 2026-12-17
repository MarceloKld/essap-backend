# Télécharge les 4 exports de la classe L1 (année active) dans postman/sorties/ et ouvre le dossier.
$api = 'http://localhost:4000/api/v1'
$dossier = 'postman/sorties'
New-Item -ItemType Directory -Force -Path $dossier | Out-Null
$c = @{ identifiant = 'sgac.demo'; motDePasse = 'Essap@Dev2026' } | ConvertTo-Json
$jeton = (Invoke-RestMethod -Method Post -Uri "$api/auth/connexion" -ContentType 'application/json' -Body $c).jetonAcces
$h = @{ Authorization = "Bearer $jeton" }
$anneeId = (Invoke-RestMethod "$api/rapports/annuel" -Headers $h).periode.anneeScolaire.id
$q = "anneeId=$anneeId&classeCode=L1"
Invoke-WebRequest -Uri "$api/jury/liste/excel?$q" -Headers $h -OutFile "$dossier/jury-liste-L1.xlsx"
Invoke-WebRequest -Uri "$api/jury/liste/word?$q" -Headers $h -OutFile "$dossier/jury-liste-L1.docx"
Invoke-WebRequest -Uri "$api/jury/liste/pdf?$q" -Headers $h -OutFile "$dossier/jury-liste-L1.pdf"
Invoke-WebRequest -Uri "$api/jury/affichage/pdf?$q" -Headers $h -OutFile "$dossier/jury-affichage-L1.pdf"
Get-ChildItem $dossier -Filter 'jury-*' | ForEach-Object { Write-Host ("OK  {0} ({1:N0} octets)" -f $_.Name, $_.Length) -ForegroundColor Green }
Invoke-Item $dossier