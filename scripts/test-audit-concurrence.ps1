# 30 ecritures d'audit SIMULTANEES dans DEMO-LOCAL, puis verification de la chaine.
$api = 'http://localhost:4000/api/v1'
function Jeton($identifiant) {
    $c = @{ identifiant = $identifiant; motDePasse = 'Essap@Dev2026' } | ConvertTo-Json
    return (Invoke-RestMethod -Method Post -Uri "$api/auth/connexion" -ContentType 'application/json' -Body $c).jetonAcces
}
$sa = Jeton 'superadmin'
$dg = Jeton 'dg.demo'
$hSa = @{ Authorization = "Bearer $sa" }
$institutId = (Invoke-RestMethod "$api/instituts?q=DEMO-LOCAL" -Headers $hSa).donnees[0].id
$hDg = @{ Authorization = "Bearer $dg"; 'X-Institut-Id' = "$institutId" }

function Chaine { return (Invoke-RestMethod "$api/audit-integrite?institutId=$institutId" -Headers $hSa).chaines[0] }
$avant = Chaine
Write-Host ("Avant : {0} lignes, valide = {1}" -f $avant.lignes, $avant.valide)

# Chaque PUT enregistre une ligne d'audit (JURY_SEUILS_MODIFIES) dans la chaine de DEMO-LOCAL
$corps = '{"bas":50,"moyen":80,"haut":90,"ordre":100}'
$codes = 1..30 | ForEach-Object -Parallel {
    $r = Invoke-WebRequest -Method Put -Uri "$($using:api)/jury/parametres" -Headers $using:hDg -ContentType 'application/json' -Body $using:corps -SkipHttpErrorCheck
    [int]$r.StatusCode
} -ThrottleLimit 10

$reussies = @($codes | Where-Object { $_ -eq 200 }).Count
Write-Host ("Reponses : {0} x 200, autres : {1}" -f $reussies, (($codes | Where-Object { $_ -ne 200 } | Group-Object | ForEach-Object { "$($_.Count) x $($_.Name)" }) -join ', '))

$apres = Chaine
Write-Host ("Apres : {0} lignes, valide = {1}, tete au rang {2}" -f $apres.lignes, $apres.valide, $apres.tete.rang)
$attendu = $avant.lignes + $reussies
if ($apres.valide -and $apres.lignes -eq $attendu -and $apres.tete.rang -eq $attendu) {
    Write-Host ("OK  chaine intacte, {0} ecritures simultanees = {0} lignes de plus, sans trou ni doublon de rang" -f $reussies) -ForegroundColor Green
} else {
    Write-Host ("ECHEC : attendu {0} lignes, valide, obtenu {1} lignes (valide = {2})" -f $attendu, $apres.lignes, $apres.valide) -ForegroundColor Red
    if ($apres.premiereAlteration) { Write-Host ("Premiere alteration : rang {0} - {1}" -f $apres.premiereAlteration.rang, $apres.premiereAlteration.motif) -ForegroundColor Red }
}