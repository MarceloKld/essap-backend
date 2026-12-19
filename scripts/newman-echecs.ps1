# Lance une collection Postman et affiche les requetes en echec DANS L'ORDRE, avec le code, le corps de la reponse et l'identite du jeton.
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

$json = Join-Path ([System.IO.Path]::GetTempPath()) 'newman-resultat.json'
if (Test-Path $json) { Remove-Item $json -Force }
$null = npx --yes newman run $Collection --environment postman/env-local.json --reporters json --reporter-json-export $json --color off 2>&1
if (-not (Test-Path $json)) { Write-Host "Newman n'a produit aucun resultat." -ForegroundColor Red; return }

$run = (Get-Content $json -Raw | ConvertFrom-Json -Depth 100).run
Write-Host ('Requetes : {0} (en echec : {1}) | Verifications : {2} (en echec : {3})' -f $run.stats.requests.total, $run.stats.requests.failed, $run.stats.assertions.total, $run.stats.assertions.failed)

$echecs = @()
foreach ($e in $run.executions) {
    $mauvaises = @($e.assertions | Where-Object { $_.error })
    if ($mauvaises.Count -gt 0) { $echecs += [pscustomobject]@{ E = $e; Mauvaises = $mauvaises } }
}
if ($echecs.Count -eq 0) { Write-Host 'Aucun echec.' -ForegroundColor Green; return }

Write-Host "`nREQUETES EN ECHEC (dans l'ordre) :" -ForegroundColor Yellow
$n = 0
foreach ($x in $echecs) {
    $n++
    $u = $x.E.request.url
    $chemin = if ($u.path) { '/' + (@($u.path) -join '/') } else { [string]$u }
    Write-Host ('{0,3}. [{1}] {2} {3}   <- {4}' -f $n, $x.E.response.code, $x.E.request.method, $chemin, $x.E.item.name)
}

Write-Host ("`nDETAIL DES {0} PREMIERS :" -f $Details) -ForegroundColor Yellow
foreach ($x in ($echecs | Select-Object -First $Details)) {
    $e = $x.E
    Write-Host ('--- ' + $e.item.name) -ForegroundColor Cyan
    Write-Host ('Reponse : {0} {1}' -f $e.response.code, $e.response.status)
    if ($e.response.code -ge 400 -and $e.response.stream -and $e.response.stream.data) {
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