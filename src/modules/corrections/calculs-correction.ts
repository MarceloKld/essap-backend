/**
 * CORRECTIONS DE PAIEMENTS : des fonctions « pures » (ni base de données, ni réseau), donc vérifiables avec des exemples.
 *
 * Un paiement validé ne se modifie jamais : une correction l'ANNULE et, si besoin, enregistre à sa place un paiement CORRECT.
 * Le demandeur n'indique que ce qui change ; on fusionne avec le paiement d'origine pour savoir ce qui doit exister ensuite.
 */
import { versCentimes } from '../../common/utils/argent.js';

export type ModePaiement = 'ESPECES' | 'MOBILE_MONEY' | 'BANQUE';
export type DeviseCode = 'USD' | 'FC';
export const MOTIFS = ['MONTANT', 'ETUDIANT', 'FRAIS', 'MODE', 'DOUBLON', 'AUTRE'] as const;
export type MotifCorrection = (typeof MOTIFS)[number];

export const LIBELLES_MOTIF: Record<MotifCorrection, string> = {
  MONTANT: 'Erreur de montant',
  ETUDIANT: "Erreur d'étudiant",
  FRAIS: 'Erreur de frais',
  MODE: 'Erreur de mode de paiement',
  DOUBLON: 'Doublon (annulation simple)',
  AUTRE: 'Autre raison',
};

export interface Cible {
  matricule: string;
  fraisId: string;
  montantCentimes: number;
  devise: DeviseCode;
  mode: ModePaiement;
  reference: string | null;
  compteBancaireId: string | null;
}
export type PaiementOrigine = Cible;

/** Ce que le demandeur change (tout le reste est repris du paiement d'origine) */
export interface Remplacement {
  matricule?: string | undefined;
  fraisId?: string | undefined;
  montant?: number | undefined;
  devise?: DeviseCode | undefined;
  mode?: ModePaiement | undefined;
  reference?: string | undefined;
  compteBancaireId?: string | undefined;
}

export function fusionner(o: PaiementOrigine, r: Remplacement): Cible {
  const mode = r.mode ?? o.mode;
  const modeChange = mode !== o.mode;
  return {
    matricule: r.matricule ?? o.matricule,
    fraisId: r.fraisId ?? o.fraisId,
    montantCentimes: r.montant !== undefined ? versCentimes(r.montant) : o.montantCentimes,
    devise: r.devise ?? o.devise,
    mode,
    // Si le mode change, la référence et le compte de l'ancien mode ne suivent PAS
    reference: r.reference ?? (modeChange ? null : o.reference),
    compteBancaireId: r.compteBancaireId ?? (modeChange ? null : o.compteBancaireId),
  };
}

/** Mêmes règles que l'enregistrement d'un paiement : espèces sans référence, banque avec bordereau ET compte, mobile money avec référence. */
export function verifierCible(c: Cible): string | null {
  if (!Number.isInteger(c.montantCentimes) || c.montantCentimes < 1) return 'Le montant doit être supérieur à zéro.';
  if (c.mode === 'ESPECES') {
    if (c.reference) return "Un paiement en espèces n'a pas de référence.";
    if (c.compteBancaireId) return "Un paiement en espèces n'utilise pas de compte bancaire.";
  } else if (c.mode === 'BANQUE') {
    if (!c.reference) return 'Indiquez le numéro du bordereau.';
    if (!c.compteBancaireId) return 'Indiquez le compte bancaire utilisé.';
  } else {
    if (!c.reference) return 'Indiquez la référence de la transaction mobile money.';
    if (c.compteBancaireId) return "Le mobile money n'utilise pas de compte bancaire.";
  }
  return null;
}

/** Ce qui change entre l'origine et la cible (pour l'affichage et la trace) */
export function changements(o: PaiementOrigine, c: Cible): string[] {
  const liste: string[] = [];
  if (c.matricule !== o.matricule) liste.push('etudiant');
  if (c.fraisId !== o.fraisId) liste.push('frais');
  if (c.montantCentimes !== o.montantCentimes) liste.push('montant');
  if (c.devise !== o.devise) liste.push('devise');
  if (c.mode !== o.mode) liste.push('mode');
  if (c.reference !== o.reference) liste.push('reference');
  if (c.compteBancaireId !== o.compteBancaireId) liste.push('compte');
  return liste;
}

export interface VerdictDemande {
  erreur: string | null;
  cible: Cible | null; // null : annulation simple, sans remplacement
  changements: string[];
}

/** Le motif choisi doit correspondre à ce qui change réellement. */
export function verifierDemande(motif: MotifCorrection, o: PaiementOrigine, r: Remplacement | null): VerdictDemande {
  const refus = (erreur: string): VerdictDemande => ({ erreur, cible: null, changements: [] });
  if (motif === 'DOUBLON') {
    return r ? refus("Un doublon s'annule simplement : n'indiquez pas de remplacement.") : { erreur: null, cible: null, changements: [] };
  }
  if (!r) {
    return motif === 'AUTRE' ? { erreur: null, cible: null, changements: [] } : refus(`Le motif « ${LIBELLES_MOTIF[motif]} » demande un remplacement : indiquez ce qui doit être corrigé.`);
  }
  const cible = fusionner(o, r);
  const ch = changements(o, cible);
  if (ch.length === 0) return refus("Le remplacement est identique au paiement d'origine : rien à corriger.");
  const erreurCible = verifierCible(cible);
  if (erreurCible) return refus(erreurCible);

  const exige: Partial<Record<MotifCorrection, { champs: string[]; texte: string }>> = {
    MONTANT: { champs: ['montant', 'devise'], texte: 'le montant (ou la devise)' },
    ETUDIANT: { champs: ['etudiant'], texte: "l'étudiant" },
    FRAIS: { champs: ['frais'], texte: 'le frais' },
    MODE: { champs: ['mode'], texte: 'le mode de paiement' },
  };
  const attendu = exige[motif];
  if (attendu && !attendu.champs.some((c) => ch.includes(c))) {
    return refus(`Le motif « ${LIBELLES_MOTIF[motif]} » suppose que ${attendu.texte} change. Choisissez « ${LIBELLES_MOTIF.AUTRE} » pour une autre correction.`);
  }
  return { erreur: null, cible, changements: ch };
}