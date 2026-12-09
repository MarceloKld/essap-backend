-- CreateEnum
CREATE TYPE "statut_depense" AS ENUM ('EN_ATTENTE', 'VALIDEE', 'REFUSEE', 'ANNULEE');

-- AlterEnum
ALTER TYPE "type_mouvement" ADD VALUE 'ANNULATION_DEPENSE';

-- AlterTable
ALTER TABLE "mouvements_caisse" ADD COLUMN     "depense_id" UUID;

-- CreateTable
CREATE TABLE "categories_depense" (
    "id" SERIAL NOT NULL,
    "institut_id" INTEGER NOT NULL,
    "libelle" VARCHAR(100) NOT NULL,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "cree_le" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "categories_depense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "depenses" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "institut_id" INTEGER NOT NULL,
    "annee_id" INTEGER,
    "categorie_id" INTEGER NOT NULL,
    "libelle" VARCHAR(200) NOT NULL,
    "beneficiaire" VARCHAR(150) NOT NULL,
    "montant" DECIMAL(14,2) NOT NULL,
    "devise" "devise" NOT NULL,
    "mode" "mode_paiement" NOT NULL,
    "compte_bancaire_id" UUID,
    "reference" VARCHAR(80),
    "date_depense" DATE NOT NULL,
    "statut" "statut_depense" NOT NULL DEFAULT 'EN_ATTENTE',
    "cle_idempotence" VARCHAR(64),
    "valide_le" TIMESTAMPTZ(3),
    "valide_par" UUID,
    "refuse_le" TIMESTAMPTZ(3),
    "refuse_par" UUID,
    "motif_refus" VARCHAR(500),
    "annule_le" TIMESTAMPTZ(3),
    "annule_par" UUID,
    "motif_annulation" VARCHAR(500),
    "cree_par" UUID,
    "cree_le" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifie_le" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "depenses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "categories_depense_institut_id_libelle_key" ON "categories_depense"("institut_id", "libelle");

-- CreateIndex
CREATE INDEX "depenses_institut_id_statut_date_depense_idx" ON "depenses"("institut_id", "statut", "date_depense");

-- CreateIndex
CREATE INDEX "depenses_institut_id_categorie_id_idx" ON "depenses"("institut_id", "categorie_id");

-- CreateIndex
CREATE UNIQUE INDEX "depenses_institut_id_cle_idempotence_key" ON "depenses"("institut_id", "cle_idempotence");

-- CreateIndex
CREATE INDEX "mouvements_caisse_depense_id_idx" ON "mouvements_caisse"("depense_id");

-- AddForeignKey
ALTER TABLE "mouvements_caisse" ADD CONSTRAINT "mouvements_caisse_depense_id_fkey" FOREIGN KEY ("depense_id") REFERENCES "depenses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "categories_depense" ADD CONSTRAINT "categories_depense_institut_id_fkey" FOREIGN KEY ("institut_id") REFERENCES "instituts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "depenses" ADD CONSTRAINT "depenses_institut_id_fkey" FOREIGN KEY ("institut_id") REFERENCES "instituts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "depenses" ADD CONSTRAINT "depenses_annee_id_fkey" FOREIGN KEY ("annee_id") REFERENCES "annees_scolaires"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "depenses" ADD CONSTRAINT "depenses_categorie_id_fkey" FOREIGN KEY ("categorie_id") REFERENCES "categories_depense"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "depenses" ADD CONSTRAINT "depenses_compte_bancaire_id_fkey" FOREIGN KEY ("compte_bancaire_id") REFERENCES "comptes_bancaires"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "depenses" ADD CONSTRAINT "ck_depense_montant_positif" CHECK ("montant" > 0);

-- Une depense validee = UNE sortie dans le journal, et une seule annulation : jamais de double ecriture
CREATE UNIQUE INDEX "uq_mouvement_par_depense_et_type" ON "mouvements_caisse" ("depense_id", "type") WHERE "depense_id" IS NOT NULL;

-- Une ligne du journal vient soit d'un paiement, soit d'une depense, jamais des deux
ALTER TABLE "mouvements_caisse" ADD CONSTRAINT "ck_mouvement_une_seule_origine" CHECK ("paiement_id" IS NULL OR "depense_id" IS NULL);

-- La meme piece (facture) pour le meme beneficiaire ne s'enregistre qu'une fois (tant que la depense est active)
CREATE UNIQUE INDEX "uq_depense_reference_par_beneficiaire" ON "depenses" ("institut_id", "beneficiaire", "reference") WHERE "reference" IS NOT NULL AND "statut" IN ('EN_ATTENTE', 'VALIDEE');
