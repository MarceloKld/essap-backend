/**
 * AGRÉGATION DES RAPPORTS : des fonctions « pures » (ni base de données, ni réseau), donc vérifiables avec des exemples.
 *
 * Tout est en CENTIMES (nombres entiers). Les rapports lisent le JOURNAL DE CAISSE, qui est la source unique de vérité.
 *   Recettes  = ENCAISSEMENT (+) et ANNULATION_ENCAISSEMENT (-)
 *   Dépenses  = DEPENSE (+) et ANNULATION_DEPENSE (-)
 *   Les soldes d'OUVERTURE et les AJUSTEMENTS ne sont ni des recettes ni des dépenses : ils sont comptés à part.
 * Le total consolidé est en USD : une opération en FC est convertie au taux enregistré avec le paiement,
 * sinon au taux en vigueur à la date de l'opération.
 */
import { centimesVersTexte, convertirCentimes, type CodeDevise } from '../../common/utils/argent.js';

export type TypeOperation = 'ENCAISSEMENT' | 'ANNULATION_ENCAISSEMENT' | 'DEPENSE' | 'ANNULATION_DEPENSE' | 'OUVERTURE' | 'AJUSTEMENT';

export interface LigneOperation {
  id: string;
  quand: Date;
  sens: 'ENTREE' | 'SORTIE';
  type: TypeOperation;
  devise: CodeDevise;
  mode: string;
  centimes: number; // toujours positif : c'est le sens qui dit entrée ou sortie
  tauxPaiement: number | null; // le taux enregistré avec le paiement, s'il y en a un
  categorie: string | null; // catégorie du frais (recette) ou de la dépense
  natureFrais: string | null; // ACADEMIQUE ou ANNEXE (recettes seulement)
  classe: string | null;
  filiere: string | null;
  matricule: string | null;
  etudiant: string | null;
  frais: string | null;
  beneficiaire: string | null;
  libelle: string;
  reference: string | null;
}

export type TauxA = (quand: Date) => number | null;
export type Serie = 'jour' | 'mois' | null;

export interface LigneAnalyse {
  libelle: string;
  nature?: string;
  operations: number;
  enUsd: string; // argent reçu ou dépensé EN DOLLARS
  enFc: string; // argent reçu ou dépensé EN FRANCS
  equivalentUsd: string; // total consolidé en dollars
}
export interface Resume { enUsd: string; enFc: string; equivalentUsd: string }

export interface RapportAgrege {
  operations: number;
  operationsSansTaux: number;
  parDevise: { devise: CodeDevise; recettes: string; depenses: string; resultat: string }[];
  consolide: { devise: 'USD'; recettes: string; depenses: string; resultat: string };
  recettes: { parCategorie: LigneAnalyse[]; parClasse: LigneAnalyse[]; parMode: LigneAnalyse[]; parNature: LigneAnalyse[] };
  depenses: { parCategorie: LigneAnalyse[]; parMode: LigneAnalyse[] };
  evolution: { cle: string; recettes: Resume; depenses: Resume; resultatEquivalentUsd: string }[];
  horsResultat: { ouvertures: { devise: CodeDevise; montant: string }[]; ajustements: { devise: CodeDevise; montant: string }[] };
}

const DECALAGE_KINSHASA_MS = 3_600_000;
const DEVISES: CodeDevise[] = ['USD', 'FC'];
export const MODES: Record<string, string> = { ESPECES: 'Espèces', MOBILE_MONEY: 'Mobile money', BANQUE: 'Banque' };
export const NATURES_FRAIS: Record<string, string> = { ACADEMIQUE: 'Académique', ANNEXE: 'Annexe' };

/** Le jour (AAAA-MM-JJ) ou le mois (AAAA-MM) d'un instant, à l'heure de Kinshasa. */
export const cleJour = (quand: Date): string => new Date(quand.getTime() + DECALAGE_KINSHASA_MS).toISOString().slice(0, 10);
export const cleMois = (quand: Date): string => cleJour(quand).slice(0, 7);

/** Valeur d'une opération en USD (en centimes), ou null si elle est en FC et qu'aucun taux n'est connu. */
export function equivalentUsd(op: LigneOperation, tauxA: TauxA): number | null {
  if (op.devise === 'USD') return op.centimes;
  const taux = op.tauxPaiement ?? tauxA(op.quand);
  return taux ? convertirCentimes(op.centimes, 'FC', 'USD', taux) : null;
}

interface Cumul { usd: number; fc: number; equivalent: number; operations: number }
const nouveauCumul = (): Cumul => ({ usd: 0, fc: 0, equivalent: 0, operations: 0 });
interface Groupe { libelle: string; nature: string | null; cumul: Cumul }

function ajouter(c: Cumul, op: LigneOperation, signe: 1 | -1, equivalent: number, compter: boolean): void {
  if (op.devise === 'USD') c.usd += signe * op.centimes;
  else c.fc += signe * op.centimes;
  c.equivalent += signe * equivalent;
  if (compter) c.operations += 1; // on compte les opérations d'origine, pas leurs annulations
}

function cumulDe(groupes: Map<string, Groupe>, cle: string, libelle: string, nature: string | null): Cumul {
  let g = groupes.get(cle);
  if (!g) {
    g = { libelle, nature, cumul: nouveauCumul() };
    groupes.set(cle, g);
  }
  return g.cumul;
}

const resume = (c: Cumul): Resume => ({ enUsd: centimesVersTexte(c.usd), enFc: centimesVersTexte(c.fc), equivalentUsd: centimesVersTexte(c.equivalent) });

function lignesDe(groupes: Map<string, Groupe>): LigneAnalyse[] {
  return [...groupes.values()]
    .sort((a, b) => b.cumul.equivalent - a.cumul.equivalent || a.libelle.localeCompare(b.libelle))
    .map((g) => ({ libelle: g.libelle, ...(g.nature ? { nature: g.nature } : {}), operations: g.cumul.operations, ...resume(g.cumul) }));
}

/**
 * serie : 'jour' (rapport mensuel) ou 'mois' (rapport annuel) pour l'évolution, null pour un rapport journalier.
 * cles : les jours ou les mois de la période, pour que les périodes SANS opération apparaissent à zéro.
 */
export function agreger(ops: LigneOperation[], tauxA: TauxA, serie: Serie, cles: string[]): RapportAgrege {
  const recettes = nouveauCumul();
  const depenses = nouveauCumul();
  const parDevise: Record<CodeDevise, { rec: number; dep: number }> = { USD: { rec: 0, dep: 0 }, FC: { rec: 0, dep: 0 } };
  const rCategorie = new Map<string, Groupe>();
  const rClasse = new Map<string, Groupe>();
  const rMode = new Map<string, Groupe>();
  const rNature = new Map<string, Groupe>();
  const dCategorie = new Map<string, Groupe>();
  const dMode = new Map<string, Groupe>();
  const evolution = new Map<string, { rec: Cumul; dep: Cumul }>();
  for (const cle of cles) evolution.set(cle, { rec: nouveauCumul(), dep: nouveauCumul() });
  const ouvertures: Record<CodeDevise, number> = { USD: 0, FC: 0 };
  const ajustements: Record<CodeDevise, number> = { USD: 0, FC: 0 };
  let sansTaux = 0;

  for (const op of ops) {
    if (op.type === 'OUVERTURE') { ouvertures[op.devise] += op.centimes; continue; }
    if (op.type === 'AJUSTEMENT') { ajustements[op.devise] += op.sens === 'ENTREE' ? op.centimes : -op.centimes; continue; }

    const estRecette = op.type === 'ENCAISSEMENT' || op.type === 'ANNULATION_ENCAISSEMENT';
    const signe: 1 | -1 = op.type === 'ENCAISSEMENT' || op.type === 'DEPENSE' ? 1 : -1;
    const compter = signe === 1;
    const brut = equivalentUsd(op, tauxA);
    if (brut === null) sansTaux += 1;
    const eq = brut ?? 0;

    ajouter(estRecette ? recettes : depenses, op, signe, eq, compter);
    if (estRecette) parDevise[op.devise].rec += signe * op.centimes;
    else parDevise[op.devise].dep += signe * op.centimes;

    const categorie = op.categorie ?? 'Sans catégorie';
    if (estRecette) {
      const nature = op.natureFrais ? NATURES_FRAIS[op.natureFrais] ?? op.natureFrais : null;
      ajouter(cumulDe(rCategorie, `${op.natureFrais ?? ''}|${categorie}`, categorie, nature), op, signe, eq, compter);
      const classe = op.classe ? (op.filiere ? `${op.classe} - ${op.filiere}` : op.classe) : 'Sans classe';
      ajouter(cumulDe(rClasse, classe, classe, null), op, signe, eq, compter);
      ajouter(cumulDe(rMode, op.mode, MODES[op.mode] ?? op.mode, null), op, signe, eq, compter);
      ajouter(cumulDe(rNature, op.natureFrais ?? 'AUTRE', nature ?? 'Autre', null), op, signe, eq, compter);
    } else {
      ajouter(cumulDe(dCategorie, categorie, categorie, null), op, signe, eq, compter);
      ajouter(cumulDe(dMode, op.mode, MODES[op.mode] ?? op.mode, null), op, signe, eq, compter);
    }

    if (serie) {
      const cle = serie === 'jour' ? cleJour(op.quand) : cleMois(op.quand);
      let e = evolution.get(cle);
      if (!e) {
        e = { rec: nouveauCumul(), dep: nouveauCumul() };
        evolution.set(cle, e);
      }
      ajouter(estRecette ? e.rec : e.dep, op, signe, eq, compter);
    }
  }

  return {
    operations: ops.length,
    operationsSansTaux: sansTaux,
    parDevise: DEVISES.map((devise) => ({
      devise,
      recettes: centimesVersTexte(parDevise[devise].rec),
      depenses: centimesVersTexte(parDevise[devise].dep),
      resultat: centimesVersTexte(parDevise[devise].rec - parDevise[devise].dep),
    })),
    consolide: {
      devise: 'USD',
      recettes: centimesVersTexte(recettes.equivalent),
      depenses: centimesVersTexte(depenses.equivalent),
      resultat: centimesVersTexte(recettes.equivalent - depenses.equivalent),
    },
    recettes: { parCategorie: lignesDe(rCategorie), parClasse: lignesDe(rClasse), parMode: lignesDe(rMode), parNature: lignesDe(rNature) },
    depenses: { parCategorie: lignesDe(dCategorie), parMode: lignesDe(dMode) },
    evolution: [...evolution.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([cle, e]) => ({ cle, recettes: resume(e.rec), depenses: resume(e.dep), resultatEquivalentUsd: centimesVersTexte(e.rec.equivalent - e.dep.equivalent) })),
    horsResultat: {
      ouvertures: DEVISES.map((devise) => ({ devise, montant: centimesVersTexte(ouvertures[devise]) })),
      ajustements: DEVISES.map((devise) => ({ devise, montant: centimesVersTexte(ajustements[devise]) })),
    },
  };
}