/**
 * AIDE AUX JURYS : des fonctions « pures » (ni base de données, ni réseau), donc vérifiables avec des exemples.
 *
 * Le jury a besoin de savoir qui est « en ordre » : on calcule, pour chaque étudiant, le total des frais ACADÉMIQUES dus, ce qui
 * est payé, le reste et le pourcentage payé. Tout est en CENTIMES (nombres entiers) et en ÉQUIVALENT USD : un frais en FC est
 * converti au taux en vigueur. Les comparaisons aux seuils se font en nombres entiers (jamais d'arrondi à virgule), donc 49,99 %
 * n'est JAMAIS considéré comme « au moins 50 % ».
 */
import { centimesVersTexte, convertirCentimes, type CodeDevise } from '../../common/utils/argent.js';
import type { FraisEtudiant } from '../tresorerie/calculs-impayes.js';

export interface Seuils { bas: number; moyen: number; haut: number; ordre: number }
export const SEUILS_PAR_DEFAUT: Seuils = { bas: 50, moyen: 80, haut: 90, ordre: 100 };

/**
 * Les filtres de statut SE RECOUPENT : « au moins 50 % » contient aussi ceux à 80 %, 90 % et 100 %.
 * « Moins de 50 % » contient ceux qui n'ont rien payé ; AUCUN les isole.
 */
export const STATUTS_JURY = ['AUCUN', 'MOINS_BAS', 'AU_MOINS_BAS', 'AU_MOINS_MOYEN', 'AU_MOINS_HAUT', 'EN_ORDRE', 'NON_EN_ORDRE'] as const;
export type StatutJury = (typeof STATUTS_JURY)[number];

/** UNE seule tranche par étudiant (pour les couleurs à l'écran) */
export type Tranche = 'AUCUN_PAIEMENT' | 'MOINS_BAS' | 'BAS_A_MOYEN' | 'MOYEN_A_HAUT' | 'HAUT_A_ORDRE' | 'EN_ORDRE';

export function validerSeuils(s: Seuils): string | null {
  if (![s.bas, s.moyen, s.haut, s.ordre].every((v) => Number.isInteger(v) && v >= 1 && v <= 100)) return 'Chaque seuil doit être un entier entre 1 et 100.';
  if (!(s.bas < s.moyen && s.moyen < s.haut && s.haut < s.ordre)) return 'Les seuils doivent être strictement croissants : bas < moyen < haut < ordre.';
  return null;
}

export const libelleStatut = (statut: StatutJury, s: Seuils): string =>
  ({
    AUCUN: 'Aucun paiement',
    MOINS_BAS: `Moins de ${s.bas} %`,
    AU_MOINS_BAS: `Au moins ${s.bas} %`,
    AU_MOINS_MOYEN: `Au moins ${s.moyen} %`,
    AU_MOINS_HAUT: `Au moins ${s.haut} %`,
    EN_ORDRE: `En ordre (${s.ordre} %)`,
    NON_EN_ORDRE: 'Non en ordre',
  })[statut];

export const libelleTranche = (tranche: Tranche, s: Seuils): string =>
  ({
    AUCUN_PAIEMENT: 'Aucun paiement',
    MOINS_BAS: `Moins de ${s.bas} %`,
    BAS_A_MOYEN: `${s.bas} % à moins de ${s.moyen} %`,
    MOYEN_A_HAUT: `${s.moyen} % à moins de ${s.haut} %`,
    HAUT_A_ORDRE: `${s.haut} % à moins de ${s.ordre} %`,
    EN_ORDRE: `En ordre (${s.ordre} % et plus)`,
  })[tranche];

export interface ResultatJury {
  dueCentimes: number; // équivalent USD
  payeCentimes: number;
  resteCentimes: number;
  pourcentage: number; // 0 à 100, tronqué à 1 décimale : 100 seulement si tout est payé
  sansFrais: boolean; // aucun frais à payer : « en ordre »
  fcNonConverti: boolean; // des frais en FC et aucun taux : ils ne sont PAS dans les totaux
  parDevise: { devise: CodeDevise; du: number; paye: number; reste: number }[]; // en centimes de CHAQUE devise
  tranche: Tranche;
  statuts: Record<StatutJury, boolean>;
}

export function evaluerFinances(frais: FraisEtudiant[], taux: number | null, seuils: Seuils): ResultatJury {
  const brut: Record<CodeDevise, { du: number; paye: number }> = { USD: { du: 0, paye: 0 }, FC: { du: 0, paye: 0 } };
  let du = 0;
  let paye = 0;
  let fcNonConverti = false;
  for (const f of frais) {
    brut[f.devise].du += f.totalCentimes;
    brut[f.devise].paye += f.payeCentimes;
    if (f.devise === 'USD') {
      du += f.totalCentimes;
      paye += f.payeCentimes;
    } else if (taux) {
      du += convertirCentimes(f.totalCentimes, 'FC', 'USD', taux);
      paye += convertirCentimes(f.payeCentimes, 'FC', 'USD', taux);
    } else if (f.totalCentimes > 0) {
      fcNonConverti = true;
    }
  }

  const atteint = (seuil: number): boolean => paye * 100 >= seuil * du; // paye/du >= seuil/100, sans virgule
  const aucun = du > 0 && paye === 0;
  const statuts: Record<StatutJury, boolean> = {
    AUCUN: aucun,
    MOINS_BAS: du > 0 && !atteint(seuils.bas),
    AU_MOINS_BAS: atteint(seuils.bas),
    AU_MOINS_MOYEN: atteint(seuils.moyen),
    AU_MOINS_HAUT: atteint(seuils.haut),
    EN_ORDRE: atteint(seuils.ordre),
    NON_EN_ORDRE: !atteint(seuils.ordre),
  };
  const tranche: Tranche = aucun
    ? 'AUCUN_PAIEMENT'
    : atteint(seuils.ordre) ? 'EN_ORDRE'
    : atteint(seuils.haut) ? 'HAUT_A_ORDRE'
    : atteint(seuils.moyen) ? 'MOYEN_A_HAUT'
    : atteint(seuils.bas) ? 'BAS_A_MOYEN'
    : 'MOINS_BAS';

  return {
    dueCentimes: du, payeCentimes: paye, resteCentimes: du - paye,
    pourcentage: du === 0 ? 100 : Math.floor((paye * 1000) / du) / 10,
    sansFrais: du === 0, fcNonConverti,
    parDevise: (['USD', 'FC'] as const).map((devise) => ({ devise, du: brut[devise].du, paye: brut[devise].paye, reste: brut[devise].du - brut[devise].paye })),
    tranche, statuts,
  };
}

// ---------------------------------------------------------------------------------------
//  TOTAUX ET STATISTIQUES
// ---------------------------------------------------------------------------------------
export interface Financier { du: string; paye: string; reste: string; pourcentage: number }
export function financier(resultats: ResultatJury[]): Financier {
  const du = resultats.reduce((s, r) => s + r.dueCentimes, 0);
  const paye = resultats.reduce((s, r) => s + r.payeCentimes, 0);
  return {
    du: centimesVersTexte(du), paye: centimesVersTexte(paye), reste: centimesVersTexte(du - paye),
    pourcentage: resultats.length === 0 ? 0 : du === 0 ? 100 : Math.floor((paye * 1000) / du) / 10,
  };
}

export interface Compte { nombre: number; pourcentage: number }
export interface StatsClasse {
  effectif: number;
  enOrdre: Compte;
  nonEnOrdre: Compte;
  aucunPaiement: Compte;
  moinsBas: Compte;
  auMoinsBas: Compte;
  auMoinsMoyen: Compte;
  auMoinsHaut: Compte;
  avecDetteAncienne: Compte;
  financier: Financier;
}
export interface LigneStat { resultat: ResultatJury; detteAncienne: boolean }

export function statistiquesClasse(lignes: LigneStat[]): StatsClasse {
  const effectif = lignes.length;
  const compte = (condition: (l: LigneStat) => boolean): Compte => {
    const nombre = lignes.filter(condition).length;
    return { nombre, pourcentage: effectif === 0 ? 0 : Math.round((nombre * 1000) / effectif) / 10 };
  };
  return {
    effectif,
    enOrdre: compte((l) => l.resultat.statuts.EN_ORDRE),
    nonEnOrdre: compte((l) => l.resultat.statuts.NON_EN_ORDRE),
    aucunPaiement: compte((l) => l.resultat.statuts.AUCUN),
    moinsBas: compte((l) => l.resultat.statuts.MOINS_BAS),
    auMoinsBas: compte((l) => l.resultat.statuts.AU_MOINS_BAS),
    auMoinsMoyen: compte((l) => l.resultat.statuts.AU_MOINS_MOYEN),
    auMoinsHaut: compte((l) => l.resultat.statuts.AU_MOINS_HAUT),
    avecDetteAncienne: compte((l) => l.detteAncienne),
    financier: financier(lignes.map((l) => l.resultat)),
  };
}