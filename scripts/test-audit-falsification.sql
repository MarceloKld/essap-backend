\set ON_ERROR_STOP off
BEGIN;
INSERT INTO journal_audit (action, institut_id, details) VALUES
  ('TEST_CHAINE', 987654, '{"n":1}'), ('TEST_CHAINE', 987654, '{"n":2}'), ('TEST_CHAINE', 987654, '{"n":3}'), ('TEST_CHAINE', 987654, '{"n":4}');

\echo
\echo === 1. Chaine intacte : attendu valide = t, 4 lignes
SELECT lignes, valide, rang_altere, motif FROM verifier_chaine_audit(987654);

\echo
\echo === 2. Une modification ordinaire est REFUSEE par la base : attendu une erreur
SAVEPOINT s0;
UPDATE journal_audit SET details = '{"n":99}' WHERE chaine = 987654 AND rang = 2;
ROLLBACK TO SAVEPOINT s0;

\echo
\echo === 3. Une suppression ordinaire est REFUSEE : attendu une erreur
SAVEPOINT s1;
DELETE FROM journal_audit WHERE chaine = 987654 AND rang = 2;
ROLLBACK TO SAVEPOINT s1;

\echo
\echo === 4. Vider le journal est REFUSE : attendu une erreur
SAVEPOINT s2;
TRUNCATE journal_audit;
ROLLBACK TO SAVEPOINT s2;

\echo
\echo === 5. Quelqu un desactive le verrou et MODIFIE le contenu de la ligne 2 : attendu valide = f, rang 2, contenu modifie
SAVEPOINT s3;
ALTER TABLE journal_audit DISABLE TRIGGER trg_audit_immuable;
UPDATE journal_audit SET details = '{"n":99}' WHERE chaine = 987654 AND rang = 2;
ALTER TABLE journal_audit ENABLE TRIGGER trg_audit_immuable;
SELECT lignes, valide, rang_altere, motif FROM verifier_chaine_audit(987654);
ROLLBACK TO SAVEPOINT s3;

\echo
\echo === 6. Quelqu un SUPPRIME la ligne 2 : attendu valide = f, rang 3, lignes supprimees
SAVEPOINT s4;
ALTER TABLE journal_audit DISABLE TRIGGER trg_audit_immuable;
DELETE FROM journal_audit WHERE chaine = 987654 AND rang = 2;
ALTER TABLE journal_audit ENABLE TRIGGER trg_audit_immuable;
SELECT lignes, valide, rang_altere, motif FROM verifier_chaine_audit(987654);
ROLLBACK TO SAVEPOINT s4;

\echo
\echo === 7. Quelqu un modifie la ligne 2 ET recalcule SA propre empreinte : attendu valide = f, rang 3, ne se rattache plus
SAVEPOINT s5;
ALTER TABLE journal_audit DISABLE TRIGGER trg_audit_immuable;
UPDATE journal_audit SET details = '{"n":99}' WHERE chaine = 987654 AND rang = 2;
UPDATE journal_audit j SET empreinte = calculer_empreinte_audit(j.empreinte_precedente, j.rang, j) WHERE j.chaine = 987654 AND j.rang = 2;
ALTER TABLE journal_audit ENABLE TRIGGER trg_audit_immuable;
SELECT lignes, valide, rang_altere, motif FROM verifier_chaine_audit(987654);
ROLLBACK TO SAVEPOINT s5;

\echo
\echo === 8. Apres les falsifications annulees : la chaine est de nouveau intacte
SELECT lignes, valide FROM verifier_chaine_audit(987654);

ROLLBACK;
\echo
\echo === 9. Apres ROLLBACK : aucune trace de ce test (attendu 0)
SELECT count(*) AS lignes_de_test FROM journal_audit WHERE chaine = 987654;