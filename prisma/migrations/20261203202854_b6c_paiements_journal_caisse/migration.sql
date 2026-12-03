/*
  Warnings:

  - A unique constraint covering the columns `[institut_id,cle_idempotence]` on the table `paiements` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `montant_frais` to the `paiements` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "sens_mouvement" AS ENUM ('ENTREE', 'SORTIE');

-- CreateEnum
CREATE TYPE "type_mouvement" AS ENUM ('ENCAISSEMENT', 'ANNULATION_ENCAISSEMENT', 'DEPENSE');

-- AlterTable
ALTER TABLE "paiements" ADD COLUMN     "cle_idempotence" VARCHAR(64),
ADD COLUMN     "compte_bancaire_id" UUID,
ADD COLUMN     "montant_frais" DECIMAL(14,2) NOT NULL;

-- CreateTable
CREATE TABLE "mouvements_caisse" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "institut_id" INTEGER NOT NULL,
    "annee_id" INTEGER,
    "sens" "sens_mouvement" NOT NULL,
    "type" "type_mouvement" NOT NULL,
    "montant" DECIMAL(14,2) NOT NULL,
    "devise" "devise" NOT NULL,
    "mode" "mode_paiement" NOT NULL,
    "compte_bancaire_id" UUID,
    "paiement_id" UUID,
    "libelle" VARCHAR(200) NOT NULL,
    "operation_le" TIMESTAMPTZ(3) NOT NULL,
    "cree_par" UUID,
    "cree_le" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mouvements_caisse_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mouvements_caisse_institut_id_operation_le_idx" ON "mouvements_caisse"("institut_id", "operation_le");

-- CreateIndex
CREATE INDEX "mouvements_caisse_institut_id_devise_mode_idx" ON "mouvements_caisse"("institut_id", "devise", "mode");

-- CreateIndex
CREATE INDEX "mouvements_caisse_paiement_id_idx" ON "mouvements_caisse"("paiement_id");

-- CreateIndex
CREATE INDEX "paiements_institut_id_paye_le_idx" ON "paiements"("institut_id", "paye_le");

-- CreateIndex
CREATE UNIQUE INDEX "paiements_institut_id_cle_idempotence_key" ON "paiements"("institut_id", "cle_idempotence");

-- AddForeignKey
ALTER TABLE "mouvements_caisse" ADD CONSTRAINT "mouvements_caisse_institut_id_fkey" FOREIGN KEY ("institut_id") REFERENCES "instituts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mouvements_caisse" ADD CONSTRAINT "mouvements_caisse_compte_bancaire_id_fkey" FOREIGN KEY ("compte_bancaire_id") REFERENCES "comptes_bancaires"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mouvements_caisse" ADD CONSTRAINT "mouvements_caisse_paiement_id_fkey" FOREIGN KEY ("paiement_id") REFERENCES "paiements"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paiements" ADD CONSTRAINT "paiements_compte_bancaire_id_fkey" FOREIGN KEY ("compte_bancaire_id") REFERENCES "comptes_bancaires"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Garde-fous : les montants sont toujours positifs
ALTER TABLE "paiements" ADD CONSTRAINT "ck_paiement_montants_positifs" CHECK ("montant" > 0 AND "montant_frais" > 0);
ALTER TABLE "mouvements_caisse" ADD CONSTRAINT "ck_mouvement_montant_positif" CHECK ("montant" > 0);

-- Un meme numero de bordereau ou de transaction ne peut pas etre enregistre deux fois (sauf si le paiement est annule)
CREATE UNIQUE INDEX "uq_paiement_reference_par_mode" ON "paiements" ("institut_id", "mode", "reference") WHERE "reference" IS NOT NULL AND "statut" <> 'ANNULE';

-- Une seule ligne d'encaissement et une seule ligne d'annulation par paiement : jamais de double ecriture
CREATE UNIQUE INDEX "uq_mouvement_par_paiement_et_type" ON "mouvements_caisse" ("paiement_id", "type") WHERE "paiement_id" IS NOT NULL;

-- Journal immuable : aucune ligne ne se modifie ni ne se supprime. On ajoute une ligne inverse.
CREATE FUNCTION interdire_modification_mouvement() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Le journal de caisse est immuable : on ajoute une ligne inverse, on ne modifie jamais une ligne.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_mouvement_immuable BEFORE UPDATE OR DELETE ON "mouvements_caisse"
FOR EACH ROW EXECUTE FUNCTION interdire_modification_mouvement();
