/**
 * LA PROTECTION DU SERVEUR : des règles « pures » (ni base de données, ni horloge), donc vérifiables avec des exemples.
 */
export type NiveauProtection = 'NORMAL' | 'LIMITE' | 'BLOQUE';
export const NIVEAUX: NiveauProtection[] = ['NORMAL', 'LIMITE', 'BLOQUE'];
const RANG: Record<NiveauProtection, number> = { NORMAL: 0, LIMITE: 1, BLOQUE: 2 };

export interface MesuresProtection {
  requetesPortail: number; // requêtes du portail pendant la fenêtre de mesure
  rpsPortail: number;
  lagMs: number; // retard de la boucle du serveur
  p95PortailMs: number;
  cpuPct: number;
  fileEnAttente: number;
  refus429Pct: number; // part des requêtes du portail refusées en 429
}

export interface SeuilsProtection {
  limite: { rpsPortail: number; lagMs: number; p95PortailMs: number; cpuPct: number; fileEnAttente: number };
  bloque: { lagMs: number; p95PortailMs: number; refus429Pct: number };
}

export const SEUILS_PAR_DEFAUT: SeuilsProtection = {
  limite: { rpsPortail: 100, lagMs: 200, p95PortailMs: 1500, cpuPct: 85, fileEnAttente: 100 },
  bloque: { lagMs: 1000, p95PortailMs: 5000, refus429Pct: 50 },
};

const positif = (valeur: string | undefined, defaut: number): number => {
  if (valeur === undefined) return defaut;
  const n = Number(valeur);
  return Number.isFinite(n) && n > 0 ? n : defaut; // une valeur absente, illisible ou négative : le défaut
};

/** Les seuils, réglables par variables d'environnement (à recalibrer après les tests de charge). */
export function lireSeuils(env: Record<string, string | undefined>): SeuilsProtection {
  const d = SEUILS_PAR_DEFAUT;
  return {
    limite: {
      rpsPortail: positif(env['PROTECTION_LIMITE_RPS'], d.limite.rpsPortail),
      lagMs: positif(env['PROTECTION_LIMITE_LAG_MS'], d.limite.lagMs),
      p95PortailMs: positif(env['PROTECTION_LIMITE_P95_MS'], d.limite.p95PortailMs),
      cpuPct: positif(env['PROTECTION_LIMITE_CPU'], d.limite.cpuPct),
      fileEnAttente: positif(env['PROTECTION_LIMITE_FILE'], d.limite.fileEnAttente),
    },
    bloque: {
      lagMs: positif(env['PROTECTION_BLOQUE_LAG_MS'], d.bloque.lagMs),
      p95PortailMs: positif(env['PROTECTION_BLOQUE_P95_MS'], d.bloque.p95PortailMs),
      refus429Pct: positif(env['PROTECTION_BLOQUE_REFUS'], d.bloque.refus429Pct),
    },
  };
}

export interface Decision { niveau: NiveauProtection; raison: string | null }

/** Le niveau que réclament les mesures d'AUJOURD'HUI (la montée et la descente sont réglées par MachineProtection). */
export function niveauCible(m: MesuresProtection, s: SeuilsProtection): Decision {
  // Avec trop peu de requêtes, une latence ou une part de refus ne veulent rien dire
  const assez = m.requetesPortail >= 20;
  if (m.lagMs > s.bloque.lagMs) return { niveau: 'BLOQUE', raison: `retard de la boucle du serveur de ${Math.round(m.lagMs)} ms (seuil ${s.bloque.lagMs} ms)` };
  if (assez && m.p95PortailMs > s.bloque.p95PortailMs) return { niveau: 'BLOQUE', raison: `latence p95 du portail de ${Math.round(m.p95PortailMs)} ms (seuil ${s.bloque.p95PortailMs} ms)` };
  if (assez && m.refus429Pct > s.bloque.refus429Pct) return { niveau: 'BLOQUE', raison: `${Math.round(m.refus429Pct)} % des requêtes du portail refusées (seuil ${s.bloque.refus429Pct} %)` };
  if (m.rpsPortail > s.limite.rpsPortail) return { niveau: 'LIMITE', raison: `${Math.round(m.rpsPortail)} requêtes par seconde sur le portail (seuil ${s.limite.rpsPortail})` };
  if (m.lagMs > s.limite.lagMs) return { niveau: 'LIMITE', raison: `retard de la boucle du serveur de ${Math.round(m.lagMs)} ms (seuil ${s.limite.lagMs} ms)` };
  if (assez && m.p95PortailMs > s.limite.p95PortailMs) return { niveau: 'LIMITE', raison: `latence p95 du portail de ${Math.round(m.p95PortailMs)} ms (seuil ${s.limite.p95PortailMs} ms)` };
  if (m.cpuPct > s.limite.cpuPct) return { niveau: 'LIMITE', raison: `processeur à ${Math.round(m.cpuPct)} % (seuil ${s.limite.cpuPct} %)` };
  if (m.fileEnAttente > s.limite.fileEnAttente) return { niveau: 'LIMITE', raison: `${m.fileEnAttente} requêtes en file d'attente (seuil ${s.limite.fileEnAttente})` };
  return { niveau: 'NORMAL', raison: null };
}

/**
 * LA MONTÉE ET LA DESCENTE : on monte après N mesures consécutives (un pic isolé ne change rien), on descend UN niveau à la fois
 * après M mesures calmes consécutives (le serveur ne rouvre pas toutes les vannes d'un coup).
 */
export class MachineProtection {
  private niveauCourant: NiveauProtection = 'NORMAL';
  private montees = 0;
  private descentes = 0;

  constructor(private readonly options: { evaluationsPourMonter: number; evaluationsPourDescendre: number }) {}

  get niveau(): NiveauProtection {
    return this.niveauCourant;
  }

  /** Renvoie true si le niveau vient de changer. */
  entree(cible: NiveauProtection): boolean {
    const c = RANG[cible];
    const n = RANG[this.niveauCourant];
    if (c > n) {
      this.descentes = 0;
      this.montees += 1;
      if (this.montees < this.options.evaluationsPourMonter) return false;
      this.niveauCourant = cible;
      this.montees = 0;
      return true;
    }
    if (c < n) {
      this.montees = 0;
      this.descentes += 1;
      if (this.descentes < this.options.evaluationsPourDescendre) return false;
      this.niveauCourant = NIVEAUX[n - 1] ?? 'NORMAL';
      this.descentes = 0;
      return true;
    }
    this.montees = 0;
    this.descentes = 0;
    return false;
  }
}