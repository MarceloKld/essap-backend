# Appelle directement les routes des instantanés (sans Postman) avec sgac.demo et affiche le code de chaque réponse.
$api = 'http://localhost:4000/api/v1'
$c = @{ identifiant = 'sgac.demo'; motDePasse = 'Essap@Dev2026' } | ConvertTo-Json
$jeton = (Invoke-RestMethod -Method Post -Uri "$api/auth/connexion" -ContentType 'application/json' -Body $c).jetonAcces
$h = @{ Authorization = "Bearer $jeton" }

function Appeler([string]$chemin) {
    $r = Invoke-WebRequest -Method Get -Uri ($api + $chemin) -Headers $h -SkipHttpErrorCheck
    $reussi = $r.StatusCode -ge 200 -and $r.StatusCode -lt 300
    $detail = ''
    if (-not $reussi) {
        $detail = '  -> ' + ([string]$r.Content -replace '\s+', ' ')
        if ($detail.Length -gt 240) { $detail = $detail.Substring(0, 240) }
    }
    $couleur = if ($reussi) { 'Green' } else { 'Red' }
    Write-Host ('{0}  GET {1}{2}' -f $r.StatusCode, $chemin, $detail) -ForegroundColor $couleur
    return $r
}

$liste = Appeler '/jury/instantanes?limite=3'
$id = ($liste.Content | ConvertFrom-Json).donnees[0].id
if (-not $id) { Write-Host "Aucun instantane : lancez d'abord la collection B7b-3." -ForegroundColor Yellow; return }
$base = '/jury/instantanes/' + $id
$null = Appeler ($base + '?limite=2')
$null = Appeler ($base + '/affichage')
$null = Appeler ($base + '/excel')
$null = Appeler ($base + '/word')
$null = Appeler ($base + '/pdf')
$null = Appeler ($base + '/affichage/pdf')
$null = Appeler '/jury/instantanes/00000000-0000-4000-8000-000000000000'
$null = Appeler '/jury/instantanes/00000000-0000-4000-8000-000000000000/pdf'