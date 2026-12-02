-- CreateTable
CREATE TABLE "comptes_bancaires" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "institut_id" INTEGER NOT NULL,
    "banque" VARCHAR(100) NOT NULL,
    "intitule" VARCHAR(150) NOT NULL,
    "numero_compte" VARCHAR(40) NOT NULL,
    "devise" "devise" NOT NULL,
    "agence" VARCHAR(100),
    "swift" VARCHAR(11),
    "visible_etudiants" BOOLEAN NOT NULL DEFAULT false,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "cree_par" UUID,
    "cree_le" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifie_le" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "comptes_bancaires_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "comptes_bancaires_institut_id_actif_idx" ON "comptes_bancaires"("institut_id", "actif");

-- CreateIndex
CREATE UNIQUE INDEX "comptes_bancaires_institut_id_banque_numero_compte_key" ON "comptes_bancaires"("institut_id", "banque", "numero_compte");

-- AddForeignKey
ALTER TABLE "comptes_bancaires" ADD CONSTRAINT "comptes_bancaires_institut_id_fkey" FOREIGN KEY ("institut_id") REFERENCES "instituts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Garde-fous sur les taux de change : jamais nul ou negatif, et deux devises toujours differentes.
ALTER TABLE "taux_change" ADD CONSTRAINT "ck_taux_positif" CHECK ("taux" > 0);
ALTER TABLE "taux_change" ADD CONSTRAINT "ck_taux_devises_differentes" CHECK ("devise_source" <> "devise_cible");
