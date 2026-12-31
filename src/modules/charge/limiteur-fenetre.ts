/**
 * UNE LIMITE PAR CLÉ SUR UNE FENÊTRE GLISSANTE : « au plus N passages par clé en X secondes ».
 * Sert à limiter les requêtes PAR MATRICULE, quelle que soit l'adresse d'où elles viennent.
 */
export interface OptionsLimiteur {
  maxCles: number;
  maintenant?: () => number;
}

export class LimiteurFenetre {
  private readonly passages = new Map<string, number[]>();
  private readonly maintenant: () => number;

  constructor(private readonly options: OptionsLimiteur) {
    this.maintenant = options.maintenant ?? Date.now;
  }

  essayer(cle: string, limite: number, fenetreMs: number): { autorise: boolean; reessayerDansMs: number } {
    const t = this.maintenant();
    const liste = (this.passages.get(cle) ?? []).filter((x) => x > t - fenetreMs);
    if (liste.length >= limite) {
      this.passages.set(cle, liste);
      const plusAncien = liste[0] ?? t;
      return { autorise: false, reessayerDansMs: Math.max(1, plusAncien + fenetreMs - t) };
    }
    liste.push(t);
    this.passages.delete(cle);
    this.passages.set(cle, liste);
    while (this.passages.size > this.options.maxCles) {
      const plusAncienne = this.passages.keys().next();
      if (plusAncienne.done) break;
      this.passages.delete(plusAncienne.value); // bornée : un balayage de millions de matricules ne remplit pas la mémoire
    }
    return { autorise: true, reessayerDansMs: 0 };
  }
}