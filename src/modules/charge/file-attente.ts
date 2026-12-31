/**
 * UNE FILE D'ATTENTE : au plus « maxActifs » tâches en même temps ; les suivantes attendent leur tour (dans l'ordre d'arrivée),
 * jusqu'à « maxEnAttente » et « delaiMaxMs ». Au-delà, elles sont REFUSÉES tout de suite : mieux vaut dire « réessayez » que
 * laisser mille requêtes s'empiler et saturer la base pour tout le monde.
 * La limite se règle en cours de route (mode protection) : réduite, elle s'applique aux tâches suivantes ; relevée, elle libère
 * aussitôt ceux qui attendent.
 */
export class FileAttentePleine extends Error {}
export class FileAttenteDelai extends Error {}

export interface OptionsFile { maxActifs: number; maxEnAttente: number; delaiMaxMs: number }
export interface StatsFile { actifs: number; enAttente: number; traites: number; refuses: number }

interface Attente {
  debloquer: () => void;
  refuser: (erreur: Error) => void;
  minuteur: ReturnType<typeof setTimeout>;
}

export class FileAttente {
  private actifs = 0;
  private traites = 0;
  private refuses = 0;
  private readonly attente: Attente[] = [];

  constructor(private options: OptionsFile) {}

  async executer<T>(tache: () => Promise<T>): Promise<T> {
    if (this.actifs >= this.options.maxActifs) {
      if (this.attente.length >= this.options.maxEnAttente) {
        this.refuses += 1;
        throw new FileAttentePleine("File d'attente pleine");
      }
      await new Promise<void>((resolve, reject) => {
        const element: Attente = {
          debloquer: resolve,
          refuser: reject,
          minuteur: setTimeout(() => {
            const i = this.attente.indexOf(element);
            if (i >= 0) this.attente.splice(i, 1);
            this.refuses += 1;
            reject(new FileAttenteDelai("Délai d'attente dépassé"));
          }, this.options.delaiMaxMs),
        };
        this.attente.push(element);
      });
      // la place nous a été transmise par la tâche qui vient de finir : « actifs » n'a pas bougé
    } else {
      this.actifs += 1;
    }
    try {
      return await tache();
    } finally {
      this.traites += 1;
      this.liberer();
    }
  }

  private liberer(): void {
    if (this.actifs > this.options.maxActifs) {
      this.actifs -= 1; // la limite vient d'être réduite : on ne transmet pas la place
      return;
    }
    const suivant = this.attente.shift();
    if (suivant) {
      clearTimeout(suivant.minuteur);
      suivant.debloquer(); // la place passe directement au premier arrivé
    } else {
      this.actifs -= 1;
    }
  }

  reconfigurer(options: OptionsFile): void {
    this.options = options;
    while (this.actifs < options.maxActifs && this.attente.length > 0) {
      const suivant = this.attente.shift();
      if (!suivant) break;
      clearTimeout(suivant.minuteur);
      this.actifs += 1;
      suivant.debloquer();
    }
  }

  stats(): StatsFile {
    return { actifs: this.actifs, enAttente: this.attente.length, traites: this.traites, refuses: this.refuses };
  }
}