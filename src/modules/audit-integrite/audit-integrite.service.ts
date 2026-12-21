import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { ContexteRequete } from '../auth/auth.types.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import type { VerifierAuditDto } from './dto/verifier-audit.dto.js';

/** Ce que renvoie la fonction SQL verifier_chaine_audit (les colonnes « bigint » arrivent en BigInt). */
interface LigneVerification {
  lignes: bigint;
  valide: boolean;
  rang_altere: bigint | null;
  id_altere: bigint | null;
  motif: string | null;
  tete_rang: bigint;
  tete_empreinte: string | null;
}

/**
 * L'INTÉGRITÉ DU JOURNAL D'AUDIT. Chaque ligne du journal porte une empreinte qui inclut celle de la ligne précédente de sa chaîne
 * (une chaîne par institut, plus une chaîne globale). Cette vérification RECALCULE les empreintes et désigne la première ligne
 * dont le contenu ou le chaînage ne correspond plus. Le calcul est fait par la base elle-même (fonction verifier_chaine_audit).
 */
@Injectable()
export class AuditIntegriteService {
  private readonly journal = new Logger(AuditIntegriteService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async verifier(acteur: PayloadAcces, q: VerifierAuditDto, ctx: ContexteRequete) {
    // Quelles chaînes ?
    let chaines: number[] = [];
    if (q.institutId === undefined && !q.globale) {
      const lignes = await this.prisma.$queryRaw<{ chaine: number }[]>`SELECT DISTINCT chaine FROM journal_audit ORDER BY chaine`;
      chaines = lignes.map((l) => l.chaine);
    } else {
      if (q.globale) chaines.push(0);
      if (q.institutId !== undefined) {
        const institut = await this.prisma.institut.findFirst({ where: { id: q.institutId }, select: { id: true } });
        if (!institut) throw new NotFoundException('Institut introuvable.');
        chaines.push(q.institutId);
      }
    }

    const instituts = await this.prisma.institut.findMany({ where: { id: { in: chaines.filter((c) => c > 0) } }, select: { id: true, code: true, nom: true } });
    const resultats: {
      chaine: number;
      portee: 'GLOBALE' | 'INSTITUT';
      institut: { code: string; nom: string } | null;
      lignes: number;
      valide: boolean;
      premiereAlteration: { rang: number; ligneId: string; motif: string } | null;
      tete: { rang: number; empreinte: string } | null;
    }[] = [];

    for (const chaine of chaines) {
      const [r] = await this.prisma.$queryRaw<LigneVerification[]>`
        SELECT lignes, valide, rang_altere, id_altere, motif, tete_rang, tete_empreinte FROM verifier_chaine_audit(${chaine}::integer)`;
      if (!r) continue;
      const institut = instituts.find((i) => i.id === chaine);
      resultats.push({
        chaine,
        portee: chaine === 0 ? 'GLOBALE' : 'INSTITUT',
        institut: institut ? { code: institut.code, nom: institut.nom } : null,
        lignes: Number(r.lignes),
        valide: r.valide,
        premiereAlteration:
          !r.valide && r.rang_altere !== null && r.id_altere !== null ? { rang: Number(r.rang_altere), ligneId: String(r.id_altere), motif: r.motif ?? '' } : null,
        tete: r.tete_empreinte ? { rang: Number(r.tete_rang), empreinte: r.tete_empreinte } : null,
      });
    }

    const toutesValides = resultats.every((r) => r.valide);
    const premiere = resultats.find((r) => !r.valide);
    if (premiere) {
      this.journal.error(`INTÉGRITÉ DU JOURNAL D'AUDIT : chaîne ${premiere.chaine} altérée au rang ${premiere.premiereAlteration?.rang ?? '?'} (${premiere.premiereAlteration?.motif ?? ''})`);
    }
    // La vérification est elle-même tracée (dans la chaîne globale : l'action ne concerne aucun institut en particulier)
    await this.audit.enregistrer({
      action: 'AUDIT_VERIFIE', utilisateurId: acteur.sub, institutId: null, entite: 'journal_audit',
      details: {
        chaines: resultats.length, toutesValides,
        premiereAlteration: premiere?.premiereAlteration ? `chaine ${premiere.chaine} rang ${premiere.premiereAlteration.rang}` : null,
      },
      ...ctx,
    });
    return { verifieLe: new Date().toISOString(), toutesValides, chaines: resultats };
  }
}