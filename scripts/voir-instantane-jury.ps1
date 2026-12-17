# Fige la classe L1 (année active), télécharge 3 exports dans postman/sorties/ et ouvre le dossier.
$api = 'http://localhost:4000/api/v1'
$dossier = 'postman/sorties'
New-Item -ItemType Directory -Force -Path $dossier | Out-Null
$c = @{ identifiant = 'sgac.demo'; motDePasse = 'Essap@Dev2026' } | ConvertTo-Json
$jeton = (Invoke-RestMethod -Method Post -Uri "$api/auth/connexion" -ContentType 'application/json' -Body $c).jetonAcces
$h = @{ Authorization = "Bearer $jeton" }
$anneeId = (Invoke-RestMethod "$api/rapports/annuel" -Headers $h).periode.anneeScolaire.id
$nom = 'Demonstration ' + (Get-Date -Format 'dd-MM-yyyy HH-mm-ss')
$corps = @{ anneeId = $anneeId; classeCode = 'L1'; libelle = $nom } | ConvertTo-Json
$i = Invoke-RestMethod -Method Post -Uri "$api/jury/instantanes" -Headers $h -ContentType 'application/json' -Body $corps
Write-Host "OK  instantane cree : $($i.libelle) ($($i.effectif) etudiants, $($i.enOrdre) en ordre, taux $($i.tauxPaiement) %)" -ForegroundColor Green
Invoke-WebRequest -Uri "$api/jury/instantanes/$($i.id)/excel" -Headers $h -OutFile "$dossier/instantane-liste-L1.xlsx"
Invoke-WebRequest -Uri "$api/jury/instantanes/$($i.id)/pdf" -Headers $h -OutFile "$dossier/instantane-liste-L1.pdf"
Invoke-WebRequest -Uri "$api/jury/instantanes/$($i.id)/affichage/pdf" -Headers $h -OutFile "$dossier/instantane-affichage-L1.pdf"
Get-ChildItem $dossier -Filter 'instantane-*' | ForEach-Object { Write-Host ("OK  {0} ({1:N0} octets)" -f $_.Name, $_.Length) -ForegroundColor Green }
Invoke-Item $dossier