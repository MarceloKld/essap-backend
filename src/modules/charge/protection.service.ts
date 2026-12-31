import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { ContexteRequete } from '../auth/auth.types.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { lireSeuils, MachineProtection, niveauCible, type MesuresProtection, type NiveauProtection } from './calculs-protection.js';
import { ChargeService } from './charge.service.js';
import type { DefinirProtectionDto } from './dto/protection.dto.js';
import { MetriquesService } from './metriques.service.js';

const PERIODE_EVALUATION_MS = 5000;
const DUREE_MANUELLE_DEFAUT_MINUTES = 120;

/**
 * LE MODE PROTECTION : NORMAL, LIMITÉ, BLOQUÉ. Il se décide tout seul d'après les mesures (toutes les 5 secondes), ou à la main
 * (Super Admin seulement). Un mode manuel prime sur l'automatique jusqu'à son expiration, mais l'automatique continue de mesurer :
 * quand le manuel se termine, le niveau juste reprend aussitôt.
 */
@Injectable()
export class ProtectionService implements OnModuleInit, OnModuleDestroy {
  private readonly journal = new Logger(ProtectionService.name);
  private readonly seuils = lireSeuils(process.env);
  private readonly machine = new MachineProtection({ evaluationsPourMonter: 2, evaluationsPourDescendre: 12 }); // 10 s pour monter, 1 minute pour descendre
  private manuel: { niveau: NiveauProtection; raison: string; expireLe: Date; parId: string } | null = null;
  private effectif: NiveauProtection = 'NORMAL';
  private depuis = new Date();
  private raisonAuto: string | null = null;
  private minuteur: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly metriques: MetriquesService,
    private readonly charge: ChargeService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    this.minuteur = setInterval(() => {
      void this.evaluer();
    }, PERIODE_EVALUATION_MS);
    this.minuteur.unref(); // le minuteur ne retient jamais l'arrêt du serveur
  }

  onModuleDestroy(): void {
    if (this.minuteur) clearInterval(this.minuteur);
  }

  niveauEffectif(): NiveauProtection {
    return this.effectif;
  }

  etat() {
    return {
      niveau: this.effectif,
      source: this.manuel ? ('MANUEL' as const) : ('AUTO' as const),
      raison: this.manuel ? this.manuel.raison : this.effectif === 'NORMAL' ? null : this.raisonAuto,
      depuis: this.depuis.toISOString(),
      expireLe: this.manuel ? this.manuel.expireLe.toISOString() : null,
      parId: this.manuel ? this.manuel.parId : null,
      automatique: { niveau: this.machine.niveau, raison: this.machine.niveau === 'NORMAL' ? null : this.raisonAuto },
      seuils: this.seuils,
    };
  }

  /** Super Admin : forcer un niveau (NORMAL = lever le mode forcé et revenir à l'automatique). */
  async definirManuel(acteur: PayloadAcces, dto: DefinirProtectionDto, ctx: ContexteRequete) {
    const duree = dto.dureeMinutes ?? DUREE_MANUELLE_DEFAUT_MINUTES;
    this.manuel = dto.niveau === 'NORMAL' ? null : { niveau: dto.niveau, raison: dto.raison, expireLe: new Date(Date.now() + duree * 60_000), parId: acteur.sub };
    await this.audit.enregistrer({
      action: 'PROTECTION_MANUELLE', utilisateurId: acteur.sub, institutId: null, entite: 'protection',
      details: { niveau: dto.niveau, raison: dto.raison, dureeMinutes: dto.niveau === 'NORMAL' ? null : duree },
      ...ctx,
    });
    await this.appliquer('MANUEL');
    return this.etat();
  }

  /** Une évaluation : on mesure, on décide, et on applique si le niveau change. */
  async evaluer(): Promise<void> {
    try {
      this.metriques.echantillonner();
      const capteurs = this.metriques.derniersCapteurs();
      const m = this.metriques.fenetre(10);
      const file = this.charge.etat().file;
      const mesures: MesuresProtection = {
        requetesPortail: m.requetesPortail,
        rpsPortail: m.rpsPortail,
        lagMs: capteurs.lagMs,
        p95PortailMs: m.p95PortailMs,
        cpuPct: capteurs.cpuPct,
        fileEnAttente: file.enAttente,
        refus429Pct: m.requetesPortail > 0 ? Math.round((m.e429Portail * 100) / m.requetesPortail) : 0,
      };
      const decision = niveauCible(mesures, this.seuils);
      if (decision.raison) this.raisonAuto = decision.raison;
      this.machine.entree(decision.niveau);

      let origine: 'AUTO' | 'EXPIRATION' = 'AUTO';
      if (this.manuel && this.manuel.expireLe.getTime() <= Date.now()) {
        this.manuel = null; // le mode forcé est terminé : l'automatique reprend
        origine = 'EXPIRATION';
      }
      await this.appliquer(origine);
    } catch (erreur) {
      this.journal.error(`Évaluation de la protection impossible : ${erreur instanceof Error ? erreur.message : String(erreur)}`);
    }
  }

  private async appliquer(origine: 'AUTO' | 'MANUEL' | 'EXPIRATION'): Promise<void> {
    const nouveau = this.manuel ? this.manuel.niveau : this.machine.niveau;
    if (nouveau === this.effectif) return;
    const avant = this.effectif;
    this.effectif = nouveau;
    this.depuis = new Date();
    this.charge.appliquerNiveau(nouveau);
    const raison = this.manuel ? this.manuel.raison : this.raisonAuto;
    this.journal.warn(`PROTECTION : ${avant} -> ${nouveau} (${origine})${raison ? ` : ${raison}` : ''}`);
    try {
      await this.audit.enregistrer({
        action: 'PROTECTION_CHANGEE', institutId: null, entite: 'protection',
        details: { de: avant, vers: nouveau, origine, raison: raison ?? null },
      });
    } catch (erreur) {
      this.journal.error(`Audit du changement de protection impossible : ${erreur instanceof Error ? erreur.message : String(erreur)}`);
    }
  }
}