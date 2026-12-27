# Compare les PDF d'AVANT le depot de la photo (corrige-*) et d'APRES (photo-corrige-*) : une photo ajoute une image au PDF.
$dossier = 'postman/sorties'
function Images($f) { return ([regex]::Matches([System.Text.Encoding]::Latin1.GetString([IO.File]::ReadAllBytes($f)), '/Subtype\s*/Image')).Count }
foreach ($qui in 'ancien', 'nouveau') {
    foreach ($f in 'a4', '58') {
        $avant = "$dossier/corrige-$qui-$f.pdf"
        $apres = "$dossier/photo-corrige-$qui-$f.pdf"
        if (-not (Test-Path $avant) -or -not (Test-Path $apres)) { Write-Host "Fichier manquant pour $qui $f" -ForegroundColor Yellow; continue }
        $ia = Images $avant
        $ib = Images $apres
        $d = (Get-Item $apres).Length - (Get-Item $avant).Length
        $date1 = (Get-Item $avant).LastWriteTime.ToString('dd/MM HH:mm')
        $date2 = (Get-Item $apres).LastWriteTime.ToString('dd/MM HH:mm')
        $present = ($ib -gt $ia) -or ($d -gt 5000)
        $texte = "{0} {1} : avant ({2}) {3} image(s), apres ({4}) {5} image(s), difference {6} octets" -f $qui, $f, $date1, $ia, $date2, $ib, $d
        if ($present) { Write-Host "OK  photo presente - $texte" -ForegroundColor Green } else { Write-Host "ABSENTE ?  $texte" -ForegroundColor Red }
    }
}
$a = (Resolve-Path "$dossier/photo-corrige-nouveau-a4.pdf").Path
Write-Host "`nOuverture de : $a" -ForegroundColor Cyan
Invoke-Item $a