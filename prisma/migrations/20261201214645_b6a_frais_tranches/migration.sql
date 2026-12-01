-- DropForeignKey
ALTER TABLE "frais" DROP CONSTRAINT "frais_classe_id_fkey";

-- DropIndex
DROP INDEX "uq_frais_par_classe";

-- AlterTable
ALTER TABLE "frais" ADD COLUMN     "description" VARCHAR(500),
ADD COLUMN     "filiere_id" INTEGER,
ALTER COLUMN "classe_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "tranches" ADD COLUMN     "debut_le" DATE;

-- CreateIndex
CREATE INDEX "frais_institut_id_annee_id_filiere_id_idx" ON "frais"("institut_id", "annee_id", "filiere_id");

-- AddForeignKey
ALTER TABLE "frais" ADD CONSTRAINT "frais_filiere_id_fkey" FOREIGN KEY ("filiere_id") REFERENCES "filieres"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "frais" ADD CONSTRAINT "frais_classe_id_fkey" FOREIGN KEY ("classe_id") REFERENCES "classes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Garde-fous : la base refuse les montants nuls ou negatifs et les periodes inversees.
ALTER TABLE "frais" ADD CONSTRAINT "ck_frais_montant_positif" CHECK ("montant_total" > 0);
ALTER TABLE "tranches" ADD CONSTRAINT "ck_tranche_montant_positif" CHECK ("montant" > 0);
ALTER TABLE "tranches" ADD CONSTRAINT "ck_tranche_periode" CHECK ("debut_le" IS NULL OR "echeance_le" IS NULL OR "debut_le" <= "echeance_le");
