# Désactive les frais parasites créés par la collection Postman B6a (libellés « Classe », « Atelier » ou « SA » + 8 chiffres).
# Ne touche à aucun frais qui a déjà un paiement.
$sql = @"
SELECT count(*) AS frais_de_test_actifs FROM frais WHERE actif AND libelle ~ '^(Classe|Atelier|SA)[0-9]{8}$'
  AND NOT EXISTS (SELECT 1 FROM paiements p WHERE p.frais_id = frais.id);
UPDATE frais SET actif = false WHERE actif AND libelle ~ '^(Classe|Atelier|SA)[0-9]{8}$'
  AND NOT EXISTS (SELECT 1 FROM paiements p WHERE p.frais_id = frais.id);
"@
$sql | docker exec -i essap_postgres psql -U essap_admin -d essap_db