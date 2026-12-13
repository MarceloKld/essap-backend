# Outils de modification de fichiers : chaque fonction refuse d'agir si le texte cherché n'est pas trouvé EXACTEMENT une fois.
# « déjà fait » (en jaune) n'est affiché que si la modification est RÉELLEMENT présente.
function Remplacer-Unique([string]$chemin, [string]$ancien, [string]$nouveau) {
    $complet = (Resolve-Path $chemin).Path
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    $t = [System.IO.File]::ReadAllText($complet, $utf8)
    # Le nouveau texte contient l'ancien : il est présent si on le retrouve en entier.
    # Sinon (il est indépendant de l'ancien, ou en est une partie) : il est présent si on le retrouve ET que l'ancien a disparu.
    $fait = if ($nouveau.Contains($ancien)) { $t.Contains($nouveau) } else { $t.Contains($nouveau) -and -not $t.Contains($ancien) }
    if ($fait) { Write-Host "déjà fait : $($nouveau.Split("`n")[0])" -ForegroundColor Yellow; return }
    $n = ([regex]::Matches($t, [regex]::Escape($ancien))).Count
    if ($n -ne 1) { Write-Host "ECHEC $chemin : texte trouvé $n fois (attendu : 1) -> $ancien" -ForegroundColor Red; return }
    [System.IO.File]::WriteAllText($complet, $t.Replace($ancien, $nouveau), $utf8)
    Write-Host "OK  $chemin ($($nouveau.Split("`n")[0]))" -ForegroundColor Green
}
# Même chose avec une expression régulière (indifférente aux fins de ligne) : remplace un bloc entier.
function Remplacer-Regex([string]$chemin, [string]$motif, [string]$bloc) {
    $complet = (Resolve-Path $chemin).Path
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    $t = [System.IO.File]::ReadAllText($complet, $utf8)
    if ($t.Contains($bloc)) { Write-Host "déjà fait : $chemin" -ForegroundColor Yellow; return }
    $n = ([regex]::Matches($t, $motif)).Count
    if ($n -ne 1) { Write-Host "ECHEC $chemin : motif trouvé $n fois (attendu : 1)" -ForegroundColor Red; return }
    $nouveau = [regex]::Replace($t, $motif, { param($m) $bloc })
    [System.IO.File]::WriteAllText($complet, $nouveau, $utf8)
    Write-Host "OK  $chemin" -ForegroundColor Green
}
# Ajoute une ligne à un modèle Prisma, où qu'il soit défini (juste avant son @@map)
function Ajouter-Ligne-Modele([string]$modele, [string]$ligne) {
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    foreach ($f in Get-ChildItem prisma/schema -Filter *.prisma) {
        $t = [System.IO.File]::ReadAllText($f.FullName, $utf8)
        $m = [regex]::Match($t, "(?s)model $modele \{.*?\r?\n\}")
        if (-not $m.Success) { continue }
        if ($m.Value.Contains($ligne)) { Write-Host "déjà fait : $modele ($ligne)" -ForegroundColor Yellow; return }
        $rx = [regex]'(\r?\n)(\s*@@map\()'
        $bloc = $rx.Replace($m.Value, "`$1  $ligne`$1`$2", 1)
        if ($bloc -eq $m.Value) { Write-Host "ECHEC : pas de @@map dans $modele" -ForegroundColor Red; return }
        [System.IO.File]::WriteAllText($f.FullName, $t.Replace($m.Value, $bloc), $utf8)
        Write-Host "OK  $($f.Name) ($modele : $ligne)" -ForegroundColor Green
        return
    }
    Write-Host "ECHEC : modèle $modele introuvable" -ForegroundColor Red
}