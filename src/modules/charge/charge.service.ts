import { Injectable } from '@nestjs/common';
import { CacheTtl, type StatsCache } from './cache-ttl.js';
import type { NiveauProtection } from './calculs-protection.js';
import { TropDeRequetesException } from './erreurs-charge.js';
import { FileAttente, FileAttenteDelai, FileAttentePleine, type OptionsFile, type StatsFile } from './file-attente.js';
import { LimiteurFenetre } from './limiteur-fenetre.js';

/** Au plus 6 calculs du portail en parallèle : le pool PostgreSQL compte 10 connexions, il en reste 4 aux paiements, à la connexion et aux reçus officiels. */
const FILE_NORMALE: OptionsFile = { maxActifs: 6, maxEnAttente: 300, delaiMaxMs: 5000 };
/** Niveau LIMITÉ ou BLOQUÉ : 2 calculs en parallèle, 20 en attente, 2 secondes. */
const FILE_LIMITEE: OptionsFile = { maxActifs: 2, maxEnAttente: 20, delaiMaxMs: 2000 };
const TOLERANCE_LIMITE_MS = 300_000; // 5 minutes

/**
 * LA TENUE EN CHARGE du portail public : mémoire courte, calculs fusionnés, file d'attente, limite par matricule.
 * Tout est dans la mémoire du processus : un serveur gratuit n'a qu'une instance. (Plusieurs instances : Redis, en B14.)
 */
@Injectable()
export class ChargeService {
  readonly ttlSituationMs = 60_000;
  readonly limiteParMatricule = 30; // par minute, toutes adresses confondues
  readonly memoire = new CacheTtl({ maxEntrees: 5000 });
  private readonly limiteur = new LimiteurFenetre({ maxCles: 50_000 });
  private readonly file = new FileAttente(FILE_NORMALE);

  /** Au plus 30 requêtes par minute pour un même matricule : un balayage réparti sur plusieurs adresses est freiné aussi. */
  limiterMatricule(matricule: string): void {
    const r = this.limiteur.essayer(`matricule:${matricule}`, this.limiteParMatricule, 60_000);
    if (!r.autorise) throw new TropDeRequetesException(Math.ceil(r.reessayerDansMs / 1000));
  }

  /** Exécute un calcul lourd derrière la file d'attente ; file pleine ou attente trop longue : « Réessayez dans quelques instants ». */
  async derriereLaFile<T>(tache: () => Promise<T>): Promise<T> {
    try {
      return await this.file.executer(tache);
    } catch (erreur) {
      if (erreur instanceof FileAttentePleine || erreur instanceof FileAttenteDelai) throw new TropDeRequetesException(2);
      throw erreur;
    }
  }

  /** Le mode protection change de niveau : on règle la file d'attente et la tolérance de la mémoire. */
  appliquerNiveau(niveau: NiveauProtection): void {
    const limite = niveau !== 'NORMAL';
    this.file.reconfigurer(limite ? FILE_LIMITEE : FILE_NORMALE);
    this.memoire.toleranceMs = limite ? TOLERANCE_LIMITE_MS : 0;
  }

  etat(): { cache: StatsCache; file: StatsFile } {
    return { cache: this.memoire.stats(), file: this.file.stats() };
  }
}