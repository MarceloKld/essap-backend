-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "type_mouvement" ADD VALUE 'OUVERTURE';
ALTER TYPE "type_mouvement" ADD VALUE 'AJUSTEMENT';

-- CreateTable
CREATE TABLE "clotures_caisse" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "institut_id" INTEGER NOT NULL,
    "jour" DATE NOT NULL,
    "coupure_le" TIMESTAMPTZ(3) NOT NULL,
    "note" VARCHAR(500),
    "cree_par" UUID,
    "cree_le" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clotures_caisse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lignes_cloture" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "cloture_id" UUID NOT NULL,
    "devise" "devise" NOT NULL,
    "attendu" DECIMAL(14,2) NOT NULL,
    "compte" DECIMAL(14,2) NOT NULL,
    "ecart" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "lignes_cloture_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "clotures_caisse_institut_id_coupure_le_idx" ON "clotures_caisse"("institut_id", "coupure_le");

-- CreateIndex
CREATE UNIQUE INDEX "clotures_caisse_institut_id_jour_key" ON "clotures_caisse"("institut_id", "jour");

-- CreateIndex
CREATE UNIQUE INDEX "lignes_cloture_cloture_id_devise_key" ON "lignes_cloture"("cloture_id", "devise");

-- AddForeignKey
ALTER TABLE "clotures_caisse" ADD CONSTRAINT "clotures_caisse_institut_id_fkey" FOREIGN KEY ("institut_id") REFERENCES "instituts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lignes_cloture" ADD CONSTRAINT "lignes_cloture_cloture_id_fkey" FOREIGN KEY ("cloture_id") REFERENCES "clotures_caisse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- L'argent compte a la caisse n'est jamais negatif (l'attendu, lui, peut l'etre : depenses sans solde d'ouverture)
ALTER TABLE "lignes_cloture" ADD CONSTRAINT "ck_ligne_cloture_compte_positif" CHECK ("compte" >= 0);

-- Une cloture est definitive : elle ne se modifie ni ne se supprime
CREATE FUNCTION interdire_modification_cloture() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Une cloture de caisse est definitive : elle ne se modifie ni ne se supprime.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_cloture_immuable BEFORE UPDATE OR DELETE ON "clotures_caisse"
FOR EACH ROW EXECUTE FUNCTION interdire_modification_cloture();
CREATE TRIGGER trg_ligne_cloture_immuable BEFORE UPDATE OR DELETE ON "lignes_cloture"
FOR EACH ROW EXECUTE FUNCTION interdire_modification_cloture();
