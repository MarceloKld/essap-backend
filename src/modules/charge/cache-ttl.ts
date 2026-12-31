/**
 * UNE MÉMOIRE COURTE, AVEC « VERSION ».
 * Une valeur n'est resservie que si sa version est celle d'aujourd'hui : quand les données changent, la version change et la valeur
 * périmée n'est JAMAIS resservie, sans qu'on ait besoin de la supprimer (c'est ainsi qu'un nouveau paiement se voit aussitôt).
 * Si 500 requêtes demandent la MÊME valeur en même temps, une seule la calcule et les autres attendent son résultat.
 */
export interface OptionsCache {
  maxEntrees: number;
  maintenant?: () => number;
}
interface Entree { version: string; valeur: unknown; expireLe: number }
export interface StatsCache { entrees: number; enCours: number; lectures: number; reussites: number; tauxReussite: number }

export class CacheTtl {
  private readonly entrees = new Map<string, Entree>();
  private readonly enCours = new Map<string, Promise<unknown>>();
  /** Niveau LIMITÉ : on sert aussi une valeur périmée de moins de X millisecondes au lieu de la recalculer. */
  toleranceMs = 0;
  private lectures = 0;
  private reussites = 0;
  private readonly maintenant: () => number;

  constructor(private readonly options: OptionsCache) {
    this.maintenant = options.maintenant ?? Date.now;
  }

  async obtenir<T>(cle: string, version: string, ttlMs: number, fabrique: () => Promise<T>): Promise<T> {
    this.lectures += 1;
    const e = this.entrees.get(cle);
    if (e && ((e.version === version && e.expireLe > this.maintenant()) || (this.toleranceMs > 0 && e.expireLe + this.toleranceMs > this.maintenant()))) {
      this.reussites += 1;
      return e.valeur as T;
    }
    // Un calcul identique est déjà en cours ? On attend le sien au lieu d'en lancer un second
    const cleDeVol = `${cle}|${version}`;
    const deja = this.enCours.get(cleDeVol);
    if (deja) return (await deja) as T;

    const promesse = (async (): Promise<T> => {
      const valeur = await fabrique(); // une erreur n'est JAMAIS mise en mémoire
      this.ecrire(cle, { version, valeur, expireLe: this.maintenant() + ttlMs });
      return valeur;
    })();
    this.enCours.set(cleDeVol, promesse);
    try {
      return await promesse;
    } finally {
      this.enCours.delete(cleDeVol);
    }
  }

  private ecrire(cle: string, entree: Entree): void {
    this.entrees.delete(cle);
    this.entrees.set(cle, entree);
    while (this.entrees.size > this.options.maxEntrees) {
      const plusAncienne = this.entrees.keys().next();
      if (plusAncienne.done) break;
      this.entrees.delete(plusAncienne.value); // la mémoire est BORNÉE : la plus ancienne part la première
    }
  }

  stats(): StatsCache {
    return {
      entrees: this.entrees.size, enCours: this.enCours.size, lectures: this.lectures, reussites: this.reussites,
      tauxReussite: this.lectures === 0 ? 0 : Math.round((this.reussites * 1000) / this.lectures) / 1000,
    };
  }
}