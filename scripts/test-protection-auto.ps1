# Preuve de l'activation AUTOMATIQUE : le serveur doit avoir ete demarre avec $env:PROTECTION_LIMITE_RPS = '5'.
$api = 'http://localhost:4000/api/v1'
$c = @{ identifiant = 'superadmin'; motDePasse = 'Essap@Dev2026' } | ConvertTo-Json
$jeton = (Invoke-RestMethod -Method Post -Uri "$api/auth/connexion" -ContentType 'application/json' -Body $c).jetonAcces
$h = @{ Authorization = "Bearer $jeton" }
function Etat { return (Invoke-RestMethod "$api/protection" -Headers $h) }

$e = Etat
Write-Host ("Avant la charge : {0} ({1})" -f $e.niveau, $e.source) -ForegroundColor Cyan
if ($e.source -eq 'MANUEL') { Write-Host "Un niveau est force a la main : remettez NORMAL avec PUT /protection d'abord." -ForegroundColor Yellow; return }
if ($e.seuils.limite.rpsPortail -gt 20) { Write-Host "Le serveur n'a pas ete demarre avec PROTECTION_LIMITE_RPS = 5 (seuil actuel : $($e.seuils.limite.rpsPortail))." -ForegroundColor Yellow; return }

Write-Host 'Charge pendant 16 secondes sur la verification publique...' -ForegroundColor Cyan
$fin = (Get-Date).AddSeconds(16)
while ((Get-Date) -lt $fin) {
    1..40 | ForEach-Object -Parallel { Invoke-WebRequest -Uri "$($using:api)/public/verification/R-DM26-999999?c=AAAAAAAAAAAAAAAA" -SkipHttpErrorCheck | Out-Null } -ThrottleLimit 20
}

Write-Host 'Charge terminee. Suivi du niveau (toutes les 10 secondes, 4 minutes au plus) :' -ForegroundColor Cyan
$derniere = ''
for ($i = 0; $i -lt 24; $i++) {
    $e = Etat
    $ligne = '{0} ({1}) {2}' -f $e.niveau, $e.source, $e.raison
    if ($ligne -ne $derniere) { Write-Host ((Get-Date).ToString('HH:mm:ss') + '  ' + $ligne); $derniere = $ligne }
    if ($e.niveau -eq 'NORMAL' -and $i -ge 2) { Write-Host 'OK  retour automatique a NORMAL' -ForegroundColor Green; break }
    Start-Sleep -Seconds 10
}