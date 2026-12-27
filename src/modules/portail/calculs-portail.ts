/**
 * PORTAIL ÉTUDIANT : des fonctions « pures » (ni base de données, ni réseau), donc vérifiables avec des exemples.
 */
export type EtatRecuPublic = 'VALIDE' | 'ANNULE' | 'REMPLACE';
export type StatutPortail = 'EN_ORDRE' | 'A_PAYER' | 'EN_RETARD';

/** « DM260090 » devient « DM2600** » : assez pour reconnaître son propre reçu, pas assez pour deviner celui d'un autre. */
export function masquerMatricule(matricule: string | null): string {
  if (!matricule) return '';
  return matricule.length <= 4 ? '*'.repeat(matricule.length) : `${matricule.slice(0, -2)}**`;
}

/** « Mukendi Kabeya Grace » devient « M.K.G. » */
export function initiales(nomComplet: string): string {
  const lettres = nomComplet
    .split(/\s+/)
    .filter((p) => p.length > 0)
    .map((p) => p.charAt(0).toUpperCase());
  return lettres.length === 0 ? '' : `${lettres.join('.')}.`;
}

/** Un reçu dont le paiement a été annulé est « remplacé » quand une correction lui a donné un remplaçant, « annulé » sinon. */
export function etatDuRecu(statutPaiement: string, aUnRemplacant: boolean): EtatRecuPublic {
  if (statutPaiement !== 'ANNULE') return 'VALIDE';
  return aUnRemplacant ? 'REMPLACE' : 'ANNULE';
}

export interface AnneeChoisissable { anneeId: number; estActive: boolean }

/**
 * L'année à afficher : celle qui est demandée (introuvable : null), sinon l'année active, sinon la plus récente.
 * La liste doit être triée de la plus récente à la plus ancienne.
 */
export function choisirAnnee<T extends AnneeChoisissable>(annees: T[], demandee?: number): T | null {
  if (annees.length === 0) return null;
  if (demandee !== undefined) return annees.find((a) => a.anneeId === demandee) ?? null;
  return annees.find((a) => a.estActive) ?? annees[0] ?? null;
}

export interface LigneAEcheance { libelle: string; resteCentimes: number; echeanceLe: Date | null }
export interface FraisAEcheance { libelle: string; devise: 'USD' | 'FC'; lignes: LigneAEcheance[] }
export interface Echeance {
  frais: string;
  tranche: string;
  echeanceLe: string;
  joursRestants: number;
  resteCentimes: number;
  devise: 'USD' | 'FC';
}

const MS_JOUR = 86_400_000;

/** Les prochaines dates limites encore à payer (la plus proche d'abord). Une échéance passée est un RETARD, pas une échéance à venir. */
export function prochainesEcheances(frais: FraisAEcheance[], aujourdhui: Date, max = 5): Echeance[] {
  const jour0 = Math.floor(aujourdhui.getTime() / MS_JOUR);
  const liste: Echeance[] = [];
  for (const f of frais) {
    for (const l of f.lignes) {
      if (l.resteCentimes <= 0 || !l.echeanceLe) continue;
      const jours = Math.floor(l.echeanceLe.getTime() / MS_JOUR) - jour0;
      if (jours < 0) continue;
      liste.push({
        frais: f.libelle, tranche: l.libelle, echeanceLe: l.echeanceLe.toISOString().slice(0, 10), joursRestants: jours,
        resteCentimes: l.resteCentimes, devise: f.devise,
      });
    }
  }
  return liste.sort((a, b) => a.joursRestants - b.joursRestants || a.frais.localeCompare(b.frais)).slice(0, max);
}

export function statutPortail(t: { resteUsd: number; resteFc: number; retardUsd: number; retardFc: number }): StatutPortail {
  if (t.retardUsd + t.retardFc > 0) return 'EN_RETARD';
  return t.resteUsd + t.resteFc > 0 ? 'A_PAYER' : 'EN_ORDRE';
}