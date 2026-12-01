-- CreateEnum
CREATE TYPE "statut_demande" AS ENUM ('EN_ATTENTE', 'FINALISEE', 'REFUSEE');

-- CreateTable
CREATE TABLE "demandes_inscription" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "reference" VARCHAR(12) NOT NULL,
    "institut_id" INTEGER NOT NULL,
    "annee_id" INTEGER NOT NULL,
    "classe_id" INTEGER NOT NULL,
    "type_demande" "type_inscription" NOT NULL DEFAULT 'INSCRIPTION',
    "statut" "statut_demande" NOT NULL DEFAULT 'EN_ATTENTE',
    "nom" VARCHAR(80) NOT NULL,
    "postnom" VARCHAR(80),
    "prenom" VARCHAR(80),
    "sexe" "sexe" NOT NULL,
    "date_naissance" DATE NOT NULL,
    "lieu_naissance" VARCHAR(100),
    "nationalite" VARCHAR(60),
    "etat_civil" "etat_civil",
    "telephone" VARCHAR(30) NOT NULL,
    "email" VARCHAR(150),
    "adresse" VARCHAR(255),
    "contact_urgence_nom" VARCHAR(150),
    "contact_urgence_telephone" VARCHAR(30),
    "dernier_diplome" VARCHAR(150),
    "annee_obtention" INTEGER,
    "etablissement_origine" VARCHAR(150),
    "ville_pays_origine" VARCHAR(100),
    "matricule_actuel" VARCHAR(30),
    "doublon_etudiant_id" UUID,
    "etudiant_id" UUID,
    "traitee_par" UUID,
    "traitee_le" TIMESTAMPTZ(3),
    "motif_refus" VARCHAR(500),
    "adresse_ip" VARCHAR(45),
    "appareil" VARCHAR(255),
    "cree_le" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifie_le" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "demandes_inscription_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "demandes_inscription_reference_key" ON "demandes_inscription"("reference");

-- CreateIndex
CREATE INDEX "demandes_inscription_institut_id_statut_cree_le_idx" ON "demandes_inscription"("institut_id", "statut", "cree_le");

-- CreateIndex
CREATE INDEX "demandes_inscription_institut_id_telephone_cree_le_idx" ON "demandes_inscription"("institut_id", "telephone", "cree_le");

-- CreateIndex
CREATE INDEX "demandes_inscription_adresse_ip_cree_le_idx" ON "demandes_inscription"("adresse_ip", "cree_le");

-- AddForeignKey
ALTER TABLE "demandes_inscription" ADD CONSTRAINT "demandes_inscription_institut_id_fkey" FOREIGN KEY ("institut_id") REFERENCES "instituts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "demandes_inscription" ADD CONSTRAINT "demandes_inscription_annee_id_fkey" FOREIGN KEY ("annee_id") REFERENCES "annees_scolaires"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "demandes_inscription" ADD CONSTRAINT "demandes_inscription_classe_id_fkey" FOREIGN KEY ("classe_id") REFERENCES "classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "demandes_inscription" ADD CONSTRAINT "demandes_inscription_etudiant_id_fkey" FOREIGN KEY ("etudiant_id") REFERENCES "etudiants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
