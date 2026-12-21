-- CreateEnum
CREATE TYPE "statut_correction" AS ENUM ('EN_ATTENTE_DG', 'EN_ATTENTE_SGAC', 'EXECUTEE', 'REFUSEE', 'RETIREE');

-- CreateEnum
CREATE TYPE "motif_correction" AS ENUM ('MONTANT', 'ETUDIANT', 'FRAIS', 'MODE', 'DOUBLON', 'AUTRE');

-- CreateEnum
CREATE TYPE "action_correction" AS ENUM ('DEMANDE', 'APPROBATION', 'CONFIRMATION', 'REFUS', 'RETRAIT', 'EXECUTION_DIRECTE');

-- CreateTable
CREATE TABLE "corrections_paiement" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "institut_id" INTEGER NOT NULL,
    "paiement_id" UUID NOT NULL,
    "paiement_remplacant_id" UUID,
    "motif" "motif_correction" NOT NULL,
    "commentaire" VARCHAR(500) NOT NULL,
    "remplacement" JSONB,
    "avant" JSONB NOT NULL,
    "statut" "statut_correction" NOT NULL,
    "directe" BOOLEAN NOT NULL DEFAULT false,
    "demande_par" UUID NOT NULL,
    "demande_le" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "execute_le" TIMESTAMPTZ(3),
    "modifie_le" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "corrections_paiement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "decisions_correction" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "correction_id" UUID NOT NULL,
    "action" "action_correction" NOT NULL,
    "par_id" UUID NOT NULL,
    "par_role" VARCHAR(20) NOT NULL,
    "commentaire" VARCHAR(500),
    "decide_le" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "decisions_correction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "corrections_paiement_institut_id_statut_demande_le_idx" ON "corrections_paiement"("institut_id", "statut", "demande_le");

-- CreateIndex
CREATE INDEX "corrections_paiement_paiement_id_idx" ON "corrections_paiement"("paiement_id");

-- CreateIndex
CREATE INDEX "corrections_paiement_demande_par_demande_le_idx" ON "corrections_paiement"("demande_par", "demande_le");

-- CreateIndex
CREATE INDEX "decisions_correction_correction_id_decide_le_idx" ON "decisions_correction"("correction_id", "decide_le");

-- AddForeignKey
ALTER TABLE "corrections_paiement" ADD CONSTRAINT "corrections_paiement_institut_id_fkey" FOREIGN KEY ("institut_id") REFERENCES "instituts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "corrections_paiement" ADD CONSTRAINT "corrections_paiement_paiement_id_fkey" FOREIGN KEY ("paiement_id") REFERENCES "paiements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "corrections_paiement" ADD CONSTRAINT "corrections_paiement_paiement_remplacant_id_fkey" FOREIGN KEY ("paiement_remplacant_id") REFERENCES "paiements"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decisions_correction" ADD CONSTRAINT "decisions_correction_correction_id_fkey" FOREIGN KEY ("correction_id") REFERENCES "corrections_paiement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Une seule demande OUVERTE par paiement
CREATE UNIQUE INDEX "uq_correction_ouverte_par_paiement" ON "corrections_paiement" ("paiement_id") WHERE "statut" IN ('EN_ATTENTE_DG', 'EN_ATTENTE_SGAC');

-- Coherence : un doublon n'a pas de remplacement ; montant, etudiant, frais et mode en ont un ; "autre" au choix
ALTER TABLE "corrections_paiement" ADD CONSTRAINT "ck_correction_remplacement" CHECK (
  ("motif" = 'DOUBLON' AND "remplacement" IS NULL)
  OR "motif" = 'AUTRE'
  OR ("motif" NOT IN ('DOUBLON', 'AUTRE') AND "remplacement" IS NOT NULL)
);

-- Une demande ne se supprime jamais, son contenu ne change jamais, une demande terminee ne change plus de statut
CREATE FUNCTION proteger_correction() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Une demande de correction ne se supprime jamais.';
  END IF;
  IF NEW.institut_id IS DISTINCT FROM OLD.institut_id
     OR NEW.paiement_id IS DISTINCT FROM OLD.paiement_id
     OR NEW.motif IS DISTINCT FROM OLD.motif
     OR NEW.commentaire IS DISTINCT FROM OLD.commentaire
     OR NEW.remplacement IS DISTINCT FROM OLD.remplacement
     OR NEW.avant IS DISTINCT FROM OLD.avant
     OR NEW.directe IS DISTINCT FROM OLD.directe
     OR NEW.demande_par IS DISTINCT FROM OLD.demande_par
     OR NEW.demande_le IS DISTINCT FROM OLD.demande_le THEN
    RAISE EXCEPTION 'Le contenu dune demande de correction ne se modifie jamais.';
  END IF;
  IF OLD.statut IN ('EXECUTEE', 'REFUSEE', 'RETIREE') AND NEW.statut IS DISTINCT FROM OLD.statut THEN
    RAISE EXCEPTION 'Une demande de correction terminee ne change plus de statut.';
  END IF;
  IF OLD.paiement_remplacant_id IS NOT NULL AND NEW.paiement_remplacant_id IS DISTINCT FROM OLD.paiement_remplacant_id THEN
    RAISE EXCEPTION 'Le paiement de remplacement ne change plus.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_correction_protegee BEFORE UPDATE OR DELETE ON "corrections_paiement"
FOR EACH ROW EXECUTE FUNCTION proteger_correction();

-- Une decision est definitive
CREATE FUNCTION interdire_modification_decision() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Une decision de correction ne se modifie ni ne se supprime.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_decision_correction_immuable BEFORE UPDATE OR DELETE ON "decisions_correction"
FOR EACH ROW EXECUTE FUNCTION interdire_modification_decision();
