# Outil de migration : crée la migration SANS l'appliquer, retire les lignes qui supprimeraient
# nos index faits à la main (Prisma ne les connaît pas), ajoute notre SQL, puis l'affiche.
# Ensuite : npx prisma migrate deploy
$script:IndexProteges = @(
  'uq_annee_active_par_institut',
  'uq_mouvement_par_paiement_et_type',
  'uq_paiement_reference_par_mode',
  'uq_recu_valide_par_paiement',
  'uq_correction_ouverte_par_paiement',
  'uq_audit_chaine_rang',
  'uq_mouvement_par_depense_et_type',
  'uq_depense_reference_par_beneficiaire'
)

function Nouvelle-Migration([string]$Nom, [string]$SqlAjoute = '') {
    npx prisma migrate dev --create-only --name $Nom
    $dossier = Get-ChildItem prisma/migrations -Directory | Sort-Object Name | Select-Object -Last 1
    $sql = Join-Path $dossier.FullName 'migration.sql'
    $motif = 'DROP INDEX.*(' + ($script:IndexProteges -join '|') + ')'
    $lignes = Get-Content $sql | Where-Object { $_ -notmatch $motif }
    Set-Content -Path $sql -Value $lignes -Encoding utf8
    if ($SqlAjoute) { Add-Content -Path $sql -Value $SqlAjoute -Encoding utf8 }
    Get-Content $sql
}