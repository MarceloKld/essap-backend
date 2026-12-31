import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ChargeService } from './charge.service.js';
import { MetriquesService } from './metriques.service.js';
import { ProtectionService } from './protection.service.js';

/** L'instantané de la surveillance : de quoi afficher un tableau de bord, et savoir POURQUOI le serveur est limité. */
@Injectable()
export class SurveillanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly metriques: MetriquesService,
    private readonly protection: ProtectionService,
    private readonly charge: ChargeService,
  ) {}

  async instantane() {
    const m10 = this.metriques.fenetre(10);
    const m300 = this.metriques.fenetre(300);
    const capteurs = this.metriques.derniersCapteurs();

    const debut = process.hrtime.bigint();
    let baseOk = true;
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      baseOk = false;
    }
    const latenceMs = Math.round((Number(process.hrtime.bigint() - debut) / 1e6) * 10) / 10;

    const memoire = process.memoryUsage();
    const mo = (octets: number): number => Math.round(octets / 1_048_576);
    return {
      genereLe: new Date().toISOString(),
      protection: this.protection.etat(),
      mesures: {
        rps: m10.rps, rpsPortail: m10.rpsPortail,
        p50Ms: m10.p50Ms, p95Ms: m10.p95Ms, p95PortailMs: m10.p95PortailMs,
        retardBoucleMs: capteurs.lagMs, cpuPct: capteurs.cpuPct,
        // sur 5 minutes
        erreurs5xx: m300.e5xx, tropDeRequetes429: m300.e429, portailIndisponible503: m300.e503, requetes5min: m300.requetes,
      },
      ...this.charge.etat(),
      base: { ok: baseOk, latenceMs },
      processus: { uptimeS: Math.round(process.uptime()), memoireMo: { rss: mo(memoire.rss), heap: mo(memoire.heapUsed) } },
      historique: this.metriques.historique(15),
    };
  }
}