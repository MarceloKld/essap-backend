-- CreateTable
CREATE TABLE "instantanes_jury" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "institut_id" INTEGER NOT NULL,
    "annee_id" INTEGER NOT NULL,
    "classe_id" INTEGER NOT NULL,
    "libelle" VARCHAR(150) NOT NULL,
    "date_reference" DATE,
    "fige_le" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fige_par" UUID,
    "effectif" INTEGER NOT NULL,
    "en_ordre" INTEGER NOT NULL,
    "taux_paiement" DECIMAL(5,1) NOT NULL,
    "donnees" JSONB NOT NULL,

    CONSTRAINT "instantanes_jury_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "instantanes_jury_institut_id_annee_id_classe_id_fige_le_idx" ON "instantanes_jury"("institut_id", "annee_id", "classe_id", "fige_le");

-- CreateIndex
CREATE UNIQUE INDEX "instantanes_jury_institut_id_annee_id_classe_id_libelle_key" ON "instantanes_jury"("institut_id", "annee_id", "classe_id", "libelle");

-- AddForeignKey
ALTER TABLE "instantanes_jury" ADD CONSTRAINT "instantanes_jury_institut_id_fkey" FOREIGN KEY ("institut_id") REFERENCES "instituts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instantanes_jury" ADD CONSTRAINT "instantanes_jury_annee_id_fkey" FOREIGN KEY ("annee_id") REFERENCES "annees_scolaires"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instantanes_jury" ADD CONSTRAINT "instantanes_jury_classe_id_fkey" FOREIGN KEY ("classe_id") REFERENCES "classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instantanes_jury" ADD CONSTRAINT "instantanes_jury_fige_par_fkey" FOREIGN KEY ("fige_par") REFERENCES "utilisateurs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "instantanes_jury" ADD CONSTRAINT "ck_instantane_effectif_positif" CHECK ("effectif" > 0);

-- Un instantane est fige : il ne se modifie ni ne se supprime. On en cree un autre.
CREATE FUNCTION interdire_modification_instantane() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Un instantane est fige : il ne se modifie ni ne se supprime. Creez-en un nouveau.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_instantane_immuable BEFORE UPDATE OR DELETE ON "instantanes_jury"
FOR EACH ROW EXECUTE FUNCTION interdire_modification_instantane();
