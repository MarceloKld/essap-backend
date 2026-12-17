import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';
import { retirerFondUni } from '../../../common/utils/fond-image.js';
import { PrismaService } from '../../../prisma/prisma.service.js';
import type { LogoInstitut } from './logo.js';

const DUREE_CACHE_MS = 10 * 60_000; // le logo change rarement : on le garde en mémoire 10 minutes
const TAILLE_MAX = 3_000_000; // 3 Mo : un logo plus gros est ignoré (le fichier s'imprime sans logo)

@Injectable()
export class LogoInstitutService {
  private readonly memoire = new Map<string, { logo: LogoInstitut | null; expire: number }>();
  private readonly journal = new Logger(LogoInstitutService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Télécharge le logo de l'institut (adresse https enregistrée par nous), le convertit en PNG et retire son fond uni.
   * En cas de problème, on renvoie null : le fichier s'imprime SANS logo, et un avertissement est écrit dans le journal du serveur.
   */
  async charger(institutId: number): Promise<LogoInstitut | null> {
    const institut = await this.prisma.institut.findFirst({ where: { id: institutId }, select: { logoUrl: true } });
    const url = institut?.logoUrl ?? null;
    if (!url) return null; // cet institut n'a pas de logo
    if (!url.startsWith('https://')) {
      this.journal.warn(`Logo ignoré (adresse non sécurisée) pour l'institut ${institutId}`);
      return null;
    }
    const memo = this.memoire.get(url);
    if (memo && memo.expire > Date.now()) return memo.logo;

    let logo: LogoInstitut | null = null;
    try {
      const reponse = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (reponse.ok) {
        const brut = Buffer.from(await reponse.arrayBuffer());
        if (brut.length > 0 && brut.length <= TAILLE_MAX) {
          const png = await retirerFondUni(await sharp(brut).png().toBuffer());
          const meta = await sharp(png).metadata();
          if (meta.width && meta.height) logo = { png, largeur: meta.width, hauteur: meta.height };
        }
      } else {
        this.journal.warn(`Logo illisible (HTTP ${reponse.status}) pour l'institut ${institutId}`);
      }
    } catch (erreur) {
      this.journal.warn(`Logo indisponible pour l'institut ${institutId} : ${erreur instanceof Error ? erreur.message : String(erreur)}`);
    }
    // Un échec n'est retenu que 30 secondes : on réessaiera vite
    this.memoire.set(url, { logo, expire: Date.now() + (logo ? DUREE_CACHE_MS : 30_000) });
    return logo;
  }
}