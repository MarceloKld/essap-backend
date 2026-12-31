# Lance une collection Postman et affiche les requetes en echec DANS L'ORDRE (sans doublons), avec le code, le corps de la reponse,
# l'identite du jeton, et les erreurs de CONNEXION (le serveur n'a pas repondu).
# Usage : .\scripts\newman-echecs.ps1 postman/B7b3-Instantanes.postman_collection.json [-Details 6]
param([Parameter(Mandatory = $true)][string]$Collection, [int]$Details = 4)
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

function Lire-Jeton($valeur) {
    if (-not $valeur -or -not ([string]$valeur).StartsWith('Bearer ')) { return '(aucun jeton exporte)' }
    $p = ([string]$valeur).Substring(7).Split('.')
    if ($p.Count -lt 2) { return '(jeton illisible)' }
    $b = $p[1].Replace('-', '+').Replace('_', '/')
    switch ($b.Length % 4) { 2 { $b += '==' } 3 { $b += '=' } }
    try { return [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b)) } catch { return '(illisible)' }
}

# Le serveur doit repondre AVANT de lancer la collection (il redemarre apres chaque modification du code)
$pret = $false
for ($essai = 1; $essai -le 30; $essai++) {
    try { if ((Invoke-RestMethod 'http://localhost:4000/api/v1/sante' -TimeoutSec 3).statut -eq 'ok') { $pret = $true; break } } catch { }
    if ($essai -eq 1) { Write-Host 'En attente du serveur...' -ForegroundColor Yellow }
    Start-Sleep -Seconds 2
}
if (-not $pret) { Write-Host 'Le serveur ne repond pas apres 60 secondes : regardez son terminal (erreur au demarrage ?).' -ForegroundColor Red; return }
$json = Join-Path ([System.IO.Path]::GetTempPath()) 'newman-resultat.json'
if (Test-Path $json) { Remove-Item $json -Force }
$null = npx --yes newman run $Collection --environment postman/env-local.json --working-dir postman --reporters json --reporter-json-export $json --color off 2>&1
if (-not (Test-Path $json)) { Write-Host "Newman n'a produit aucun resultat." -ForegroundColor Red; return }

$run = (Get-Content $json -Raw | ConvertFrom-Json -Depth 100).run
$uniques = @($run.executions | ForEach-Object { $_.item.id } | Select-Object -Unique)

# Chaque requete en echec n'est comptee qu'une fois
$echecs = @()
$vus = @{}
foreach ($e in $run.executions) {
    $mauvaises = @($e.assertions | Where-Object { $_.error })
    $reseau = $null
    if ($e.requestError) { $reseau = $e.requestError }
    if (($mauvaises.Count -gt 0 -or $reseau) -and -not $vus.ContainsKey($e.item.id)) {
        $vus[$e.item.id] = $true
        $echecs += [pscustomobject]@{ E = $e; Mauvaises = $mauvaises; Reseau = $reseau }
    }
}
Write-Host ('Requetes : {0} (en echec : {1}) | Verifications : {2} (en echec : {3})' -f $uniques.Count, $echecs.Count, $run.stats.assertions.total, $run.stats.assertions.failed)
if ($echecs.Count -eq 0) { Write-Host 'Aucun echec.' -ForegroundColor Green; return }

$sansReponse = @($echecs | Where-Object { $_.Reseau })
if ($sansReponse.Count -gt 0) {
    Write-Host ("`nLE SERVEUR N'A PAS REPONDU a {0} requete(s). Message(s) :" -f $sansReponse.Count) -ForegroundColor Red
    $sansReponse | ForEach-Object { ('{0} {1}' -f $_.Reseau.code, $_.Reseau.message).Trim() } | Group-Object | ForEach-Object { Write-Host ('  {0} fois : {1}' -f $_.Count, $_.Name) }
    Write-Host '  Verifiez que le serveur tourne : Invoke-RestMethod http://localhost:4000/api/v1/sante' -ForegroundColor Yellow
}

Write-Host "`nREQUETES EN ECHEC (dans l'ordre) :" -ForegroundColor Yellow
$n = 0
foreach ($x in $echecs) {
    $n++
    $u = $x.E.request.url
    $chemin = if ($u.path) { '/' + (@($u.path) -join '/') } else { [string]$u }
    $code = if ($x.Reseau) { 'pas de reponse' } else { $x.E.response.code }
    Write-Host ('{0,3}. [{1}] {2} {3}   <- {4}' -f $n, $code, $x.E.request.method, $chemin, $x.E.item.name)
}

Write-Host ("`nDETAIL DES {0} PREMIERS :" -f $Details) -ForegroundColor Yellow
foreach ($x in ($echecs | Select-Object -First $Details)) {
    $e = $x.E
    Write-Host ('--- ' + $e.item.name) -ForegroundColor Cyan
    if ($x.Reseau) { Write-Host ('Connexion : ' + $x.Reseau.message) -ForegroundColor Red }
    else { Write-Host ('Reponse : {0} {1}' -f $e.response.code, $e.response.status) }
    if (-not $x.Reseau -and $e.response.code -ge 400 -and $e.response.stream -and $e.response.stream.data) {
        $octets = [byte[]]@($e.response.stream.data | Select-Object -First 400)
        Write-Host ('Corps   : ' + (([System.Text.Encoding]::UTF8.GetString($octets)) -replace '\s+', ' '))
    }
    $auth = $null
    foreach ($h in @($e.request.header)) { if ($h.key -eq 'Authorization') { $auth = $h.value } }
    if (-not $auth -and $e.request.auth -and $e.request.auth.bearer) {
        $jeton = @($e.request.auth.bearer) | Where-Object { $_.key -eq 'token' } | Select-Object -First 1
        if ($jeton) { $auth = 'Bearer ' + $jeton.value }
    }
    Write-Host ('Jeton   : ' + (Lire-Jeton $auth))
    foreach ($m in $x.Mauvaises) { Write-Host ('  x ' + $m.assertion + ' : ' + $m.error.message) -ForegroundColor Red }
}