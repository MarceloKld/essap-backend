import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { monitorEventLoopDelay, type IntervalHistogram } from 'node:perf_hooks';
import { centile } from './calculs-metriques.js';

interface Seconde {
  total: number; portail: number; e5xx: number; e429: number; e503: number; e429Portail: number;
  durees: number[]; dureesPortail: number[];
}
export interface Fenetre {
  secondes: number; requetes: number; requetesPortail: number; rps: number; rpsPortail: number;
  e5xx: number; e429: number; e503: number; e429Portail: number; p50Ms: number; p95Ms: number; p95PortailMs: number;
}
export interface PointHistorique { minute: string; requetes: number; e5xx: number; e429: number; p95Ms: number }

const ECHANTILLONS_PAR_SECONDE = 100; // pour les centiles : un échantillon borné par seconde suffit
const CONSERVATION_SECONDES = 900; // 15 minutes
const RESOLUTION_BOUCLE_MS = 20;

/**
 * LES MESURES DU SERVEUR : tout est en mémoire, par seconde, sur 15 minutes. Chaque requête y laisse sa durée et son statut
 * (voir MesureMiddleware). Le retard de la boucle du serveur et le CPU sont échantillonnés toutes les 5 secondes.
 */
@Injectable()
export class MetriquesService implements OnModuleInit, OnModuleDestroy {
  private readonly secondes = new Map<number, Seconde>();
  private readonly boucle: IntervalHistogram = monitorEventLoopDelay({ resolution: RESOLUTION_BOUCLE_MS });
  private cpuPrecedent = process.cpuUsage();
  private instantPrecedent = process.hrtime.bigint();
  private lagMs = 0;
  private cpuPct = 0;

  onModuleInit(): void {
    this.boucle.enable();
  }

  onModuleDestroy(): void {
    this.boucle.disable();
  }

  enregistrer(r: { ms: number; statut: number; portail: boolean }): void {
    const t = Math.floor(Date.now() / 1000);
    let s = this.secondes.get(t);
    if (!s) {
      s = { total: 0, portail: 0, e5xx: 0, e429: 0, e503: 0, e429Portail: 0, durees: [], dureesPortail: [] };
      this.secondes.set(t, s);
      for (const cle of this.secondes.keys()) {
        if (cle < t - CONSERVATION_SECONDES) this.secondes.delete(cle);
        else break; // les secondes sont rangées dans l'ordre : on s'arrête à la première conservée
      }
    }
    s.total += 1;
    if (r.portail) s.portail += 1;
    if (r.statut >= 500) s.e5xx += 1;
    if (r.statut === 503) s.e503 += 1;
    if (r.statut === 429) {
      s.e429 += 1;
      if (r.portail) s.e429Portail += 1;
    }
    this.garder(s.durees, r.ms);
    if (r.portail) this.garder(s.dureesPortail, r.ms);
  }

  private garder(liste: number[], ms: number): void {
    if (liste.length < ECHANTILLONS_PAR_SECONDE) liste.push(ms);
    else liste[Math.floor(Math.random() * ECHANTILLONS_PAR_SECONDE)] = ms;
  }

  /** Les mesures des N dernières secondes. */
  fenetre(secondes: number): Fenetre {
    const maintenant = Math.floor(Date.now() / 1000);
    const f = { requetes: 0, requetesPortail: 0, e5xx: 0, e429: 0, e503: 0, e429Portail: 0 };
    const durees: number[] = [];
    const dureesPortail: number[] = [];
    for (let t = maintenant - secondes + 1; t <= maintenant; t++) {
      const s = this.secondes.get(t);
      if (!s) continue;
      f.requetes += s.total;
      f.requetesPortail += s.portail;
      f.e5xx += s.e5xx;
      f.e429 += s.e429;
      f.e503 += s.e503;
      f.e429Portail += s.e429Portail;
      for (const d of s.durees) durees.push(d);
      for (const d of s.dureesPortail) dureesPortail.push(d);
    }
    return {
      secondes, ...f,
      rps: Math.round((f.requetes / secondes) * 10) / 10,
      rpsPortail: Math.round((f.requetesPortail / secondes) * 10) / 10,
      p50Ms: Math.round(centile(durees, 50)),
      p95Ms: Math.round(centile(durees, 95)),
      p95PortailMs: Math.round(centile(dureesPortail, 95)),
    };
  }

  /** Une ligne par minute, pour le graphique du front. */
  historique(minutes: number): PointHistorique[] {
    const debutMinuteCourante = Math.floor(Date.now() / 60_000) * 60;
    const points: PointHistorique[] = [];
    for (let k = minutes - 1; k >= 0; k--) {
      const debut = debutMinuteCourante - k * 60;
      let requetes = 0;
      let e5xx = 0;
      let e429 = 0;
      const durees: number[] = [];
      for (let t = debut; t < debut + 60; t++) {
        const s = this.secondes.get(t);
        if (!s) continue;
        requetes += s.total;
        e5xx += s.e5xx;
        e429 += s.e429;
        for (const d of s.durees) durees.push(d);
      }
      points.push({ minute: new Date(debut * 1000).toISOString(), requetes, e5xx, e429, p95Ms: Math.round(centile(durees, 95)) });
    }
    return points;
  }

  /** Lit puis remet à zéro le retard de la boucle du serveur et le CPU (appelé toutes les 5 secondes). */
  echantillonner(): { lagMs: number; cpuPct: number } {
    const brut = this.boucle.percentile(99) / 1e6; // nanosecondes -> millisecondes
    this.lagMs = Number.isFinite(brut) ? Math.max(0, Math.round(brut - RESOLUTION_BOUCLE_MS)) : 0; // on retire la résolution du minuteur
    this.boucle.reset();
    const maintenant = process.hrtime.bigint();
    const cpu = process.cpuUsage();
    const ecouleMicro = Number(maintenant - this.instantPrecedent) / 1000;
    const utiliseMicro = cpu.user - this.cpuPrecedent.user + (cpu.system - this.cpuPrecedent.system);
    this.cpuPct = ecouleMicro > 0 ? Math.min(100, Math.round((utiliseMicro / ecouleMicro) * 100)) : 0;
    this.cpuPrecedent = cpu;
    this.instantPrecedent = maintenant;
    return { lagMs: this.lagMs, cpuPct: this.cpuPct };
  }

  derniersCapteurs(): { lagMs: number; cpuPct: number } {
    return { lagMs: this.lagMs, cpuPct: this.cpuPct };
  }
}