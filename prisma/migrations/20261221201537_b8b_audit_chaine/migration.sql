-- AlterTable
ALTER TABLE "journal_audit" ADD COLUMN     "chaine" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "empreinte" VARCHAR(64) NOT NULL DEFAULT '',
ADD COLUMN     "empreinte_precedente" VARCHAR(64) NOT NULL DEFAULT '',
ADD COLUMN     "rang" BIGINT NOT NULL DEFAULT 0;

-- 1) UNE seule definition de l'empreinte : utilisee par le declencheur, la reprise de l'existant et la verification.
--    Elle ne nomme pas la colonne de l'institut (institut_id ou extension_id) : on la lit dans la ligne.
CREATE FUNCTION calculer_empreinte_audit(precedente text, rang bigint, ligne journal_audit) RETURNS text AS $$
  SELECT encode(
    sha256(convert_to(
      precedente || '|' || rang::text || '|' ||
      jsonb_build_array(
        ligne.id, ligne.utilisateur_id,
        COALESCE(to_jsonb(ligne) -> 'institut_id', to_jsonb(ligne) -> 'extension_id'),
        ligne.action, ligne.entite, ligne.entite_id, ligne.details, ligne.avant, ligne.apres, ligne.adresse_ip, ligne.appareil,
        to_char(ligne.cree_le AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')
      )::text,
      'UTF8')),
    'hex');
$$ LANGUAGE sql STABLE;

-- 2) La chaine d'une ligne : son institut, ou 0 (chaine globale) s'il n'y en a pas
CREATE FUNCTION chaine_de_audit(ligne journal_audit) RETURNS integer AS $$
  SELECT COALESCE((to_jsonb(ligne) ->> 'institut_id')::integer, (to_jsonb(ligne) ->> 'extension_id')::integer, 0);
$$ LANGUAGE sql STABLE;

-- 3) Reprise de l'existant : chaque chaine est numerotee et chainee dans l'ordre des identifiants
DO $$
DECLARE
  r journal_audit;
  courante integer := NULL;
  precedente text := repeat('0', 64);
  numero bigint := 0;
  h text;
BEGIN
  FOR r IN SELECT * FROM journal_audit ORDER BY chaine_de_audit(journal_audit), id LOOP
    r.chaine := chaine_de_audit(r);
    IF courante IS DISTINCT FROM r.chaine THEN
      courante := r.chaine;
      precedente := repeat('0', 64);
      numero := 0;
    END IF;
    numero := numero + 1;
    h := calculer_empreinte_audit(precedente, numero, r);
    UPDATE journal_audit SET chaine = r.chaine, rang = numero, empreinte_precedente = precedente, empreinte = h WHERE id = r.id;
    precedente := h;
  END LOOP;
END
$$;

CREATE UNIQUE INDEX "uq_audit_chaine_rang" ON "journal_audit" ("chaine", "rang");

-- 4) Toute nouvelle ligne est chainee, sous un verrou par chaine (deux ecritures simultanees ne se chevauchent pas)
CREATE FUNCTION chainer_audit() RETURNS trigger AS $$
DECLARE
  derniere RECORD;
  precedente text := repeat('0', 64);
  rang_suivant bigint := 1;
BEGIN
  NEW.chaine := chaine_de_audit(NEW);
  PERFORM pg_advisory_xact_lock(hashtextextended('audit-chaine-' || NEW.chaine::text, 0));
  SELECT ja.rang, ja.empreinte INTO derniere FROM journal_audit ja WHERE ja.chaine = NEW.chaine ORDER BY ja.rang DESC LIMIT 1;
  IF FOUND THEN
    precedente := derniere.empreinte;
    rang_suivant := derniere.rang + 1;
  END IF;
  NEW.rang := rang_suivant;
  NEW.empreinte_precedente := precedente;
  NEW.empreinte := calculer_empreinte_audit(precedente, rang_suivant, NEW);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_chainage BEFORE INSERT ON "journal_audit"
FOR EACH ROW EXECUTE FUNCTION chainer_audit();

-- 5) Le journal est definitif
CREATE FUNCTION interdire_modification_audit() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Le journal daudit est definitif : il ne se modifie ni ne se supprime.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_immuable BEFORE UPDATE OR DELETE ON "journal_audit"
FOR EACH ROW EXECUTE FUNCTION interdire_modification_audit();

CREATE TRIGGER trg_audit_sans_vidage BEFORE TRUNCATE ON "journal_audit"
FOR EACH STATEMENT EXECUTE FUNCTION interdire_modification_audit();

-- 6) La verification : recalcule la chaine et designe la PREMIERE ligne altérée
CREATE FUNCTION verifier_chaine_audit(p_chaine integer)
RETURNS TABLE (lignes bigint, valide boolean, rang_altere bigint, id_altere bigint, motif text, tete_rang bigint, tete_empreinte text) AS $$
DECLARE
  r journal_audit;
  attendue text := repeat('0', 64);
  prochain bigint := 1;
  total bigint := 0;
  dernier_rang bigint := 0;
  derniere_emp text := NULL;
BEGIN
  FOR r IN SELECT * FROM journal_audit WHERE chaine = p_chaine ORDER BY rang LOOP
    total := total + 1;
    IF r.rang <> prochain THEN
      RETURN QUERY SELECT total, false, r.rang, r.id,
        format('Rang attendu %s, trouve %s : une ou plusieurs lignes ont ete supprimees (ou inserees)', prochain, r.rang), dernier_rang, derniere_emp;
      RETURN;
    END IF;
    IF r.empreinte_precedente <> attendue THEN
      RETURN QUERY SELECT total, false, r.rang, r.id,
        'La ligne ne se rattache plus a la precedente : la ligne precedente a ete modifiee', dernier_rang, derniere_emp;
      RETURN;
    END IF;
    IF calculer_empreinte_audit(r.empreinte_precedente, r.rang, r) <> r.empreinte THEN
      RETURN QUERY SELECT total, false, r.rang, r.id,
        'Le contenu de la ligne a ete modifie', dernier_rang, derniere_emp;
      RETURN;
    END IF;
    attendue := r.empreinte;
    prochain := r.rang + 1;
    dernier_rang := r.rang;
    derniere_emp := r.empreinte;
  END LOOP;
  RETURN QUERY SELECT total, true, NULL::bigint, NULL::bigint, NULL::text, dernier_rang, derniere_emp;
END;
$$ LANGUAGE plpgsql STABLE;
