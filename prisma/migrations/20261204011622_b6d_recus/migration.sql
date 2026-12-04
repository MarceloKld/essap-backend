-- AlterTable
ALTER TABLE "recus" ADD COLUMN     "premiere_impression_le" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "sequences_recu" (
    "institut_id" INTEGER NOT NULL,
    "annee" INTEGER NOT NULL,
    "dernier" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "sequences_recu_pkey" PRIMARY KEY ("institut_id","annee")
);

-- AddForeignKey
ALTER TABLE "sequences_recu" ADD CONSTRAINT "sequences_recu_institut_id_fkey" FOREIGN KEY ("institut_id") REFERENCES "instituts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sequences_recu" ADD CONSTRAINT "ck_sequence_recu_positive" CHECK ("dernier" >= 0);

-- Un seul recu VALIDE par paiement
CREATE UNIQUE INDEX "uq_recu_valide_par_paiement" ON "recus" ("paiement_id") WHERE "statut" = 'VALIDE';

-- Un recu emis est intangible : numero, paiement et contenu ne changent jamais, et il ne se supprime pas.
-- (Les compteurs d'impression et le remplacement par un autre recu restent possibles.)
CREATE FUNCTION proteger_recu() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Un recu ne se supprime jamais.';
  END IF;
  IF NEW.numero IS DISTINCT FROM OLD.numero
     OR NEW.paiement_id IS DISTINCT FROM OLD.paiement_id
     OR NEW.snapshot IS DISTINCT FROM OLD.snapshot THEN
    RAISE EXCEPTION 'Un recu emis ne se modifie jamais (numero, paiement, contenu) : un nouveau recu le remplace.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_recu_intangible BEFORE UPDATE OR DELETE ON "recus"
FOR EACH ROW EXECUTE FUNCTION proteger_recu();
