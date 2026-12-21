import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { ContexteRequete } from '../auth/auth.types.js';
import { reponsePaginee } from '../../common/dto/pagination.dto.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { centimesVersTexte, convertirCentimes, decimalVersCentimes, decimalVersTexte, type CodeDevise } from '../../common/utils/argent.js';
import { estViolationUnicite } from '../../common/utils/erreurs-prisma.js';
import { montantADemander, PaiementsService, TOLERANCE_ARRONDI } from '../paiements/paiements.service.js';
import { TauxChangeService } from '../taux-change/taux-change.service.js';
import { LIBELLES_MOTIF, verifierDemande, type Cible, type MotifCorrection, type PaiementOrigine } from './calculs-correction.js';
import type { DecisionCorrectionDto, DemanderCorrectionDto, ListerCorrectionsDto, RefusCorrectionDto } from './dto/correction.dto.js';

type Db = Prisma.TransactionClient;

const MS_JOUR = 86_400_000;
const DELAI_RAPPEL_JOURS = 3;
const OUVERTES = ['EN_ATTENTE_DG', 'EN_ATTENTE_SGAC'] as const;
const LIBELLE_STATUT: Record<string, string> = {
  EN_ATTENTE_DG: 'en attente du DG', EN_ATTENTE_SGAC: 'en attente du SGAC', EXECUTEE: 'exécutée', REFUSEE: 'refusée', RETIREE: 'retirée',
};

const nomComplet = (e: { nom: string; postnom: string | null; prenom: string | null }): string => [e.nom, e.postnom, e.prenom].filter(Boolean).join(' ');
const couper = (texte: string, max = 500): string => (texte.length > max ? texte.slice(0, max) : texte);

function messageDe(e: HttpException): string {
  const r = e.getResponse();
  const m = typeof r === 'string' ? r : (r as { message?: unknown }).message;
  return Array.isArray(m) ? m.join(' ; ') : typeof m === 'string' ? m : e.message;
}

/** Ce qui doit exister APRÈS la correction (déjà fusionné avec le paiement d'origine), conservé dans la demande. */
export interface CibleStockee extends Cible { changements: string[] }
/** Le paiement d'origine, tel qu'il était au moment de la demande. */
interface AvantStocke {
  matricule: string; etudiant: string; frais: string; fraisId: string; montant: string; devise: CodeDevise; montantFrais: string;
  deviseFrais: CodeDevise; mode: string; reference: string | null; compteBancaireId: string | null; payeLe: string;
}

export interface ResultatExecution {
  paiementAnnule: { id: string; montant: string; devise: CodeDevise; mode: string; recuNumero: string | null };
  remplacant: {
    id: string; matricule: string; frais: string; montant: string; devise: CodeDevise; montantFrais: string; deviseFrais: CodeDevise;
    mode: string; reference: string | null; taux: string | null;
  } | null;
  nouveauRecu: { id: string; numero: string } | null;
  ecritures: { type: string; sens: string; montant: string; devise: CodeDevise; mode: string }[];
}

/** Lancé à la fin d'un aperçu pour ANNULER la transaction : on voit le résultat sans rien écrire. */
class ApercuTermine extends Error {
  constructor(readonly resultat: ResultatExecution) {
    super('apercu');
  }
}

interface EntreeExecution {
  institutId: number; correctionId: string; paiementId: string; motif: MotifCorrection; commentaire: string; cible: CibleStockee | null; acteurId: string;
}

const CHAMPS_ORIGINE = {
  id: true, anneeId: true, etudiantId: true, inscriptionId: true, fraisId: true, montant: true, devise: true, montantFrais: true,
  compteBancaireId: true, mode: true, reference: true, statut: true, payeLe: true, creePar: true,
  etudiant: { select: { matricule: true, nom: true, postnom: true, prenom: true } },
  frais: { select: { libelle: true, devise: true } },
  tauxChange: { select: { id: true, taux: true } },
} satisfies Prisma.PaiementSelect;
type OrigineLue = Prisma.PaiementGetPayload<{ select: typeof CHAMPS_ORIGINE }>;

const CHAMPS_CORRECTION = {
  id: true, paiementId: true, paiementRemplacantId: true, motif: true, commentaire: true, remplacement: true, avant: true, statut: true,
  directe: true, demandePar: true, demandeLe: true, executeLe: true,
  decisions: { select: { action: true, parId: true, parRole: true, commentaire: true, decideLe: true }, orderBy: { decideLe: 'asc' as const } },
} satisfies Prisma.CorrectionPaiementSelect;
type CorrectionLue = Prisma.CorrectionPaiementGetPayload<{ select: typeof CHAMPS_CORRECTION }>;

const origineDe = (p: OrigineLue): PaiementOrigine => ({
  matricule: p.etudiant.matricule ?? '', fraisId: p.fraisId, montantCentimes: decimalVersCentimes(p.montant), devise: p.devise,
  mode: p.mode, reference: p.reference, compteBancaireId: p.compteBancaireId,
});

/**
 * LES CORRECTIONS DE PAIEMENTS. Un paiement validé ne se modifie jamais : on l'ANNULE (ligne inverse dans le journal de caisse)
 * et, si besoin, on enregistre à sa place un paiement correct avec un NOUVEAU reçu.
 * Le Budget demande, le DG approuve, le SGAC confirme (et la correction s'exécute) ; le Super Admin corrige directement.
 */
@Injectable()
export class CorrectionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly paiements: PaiementsService,
    private readonly taux: TauxChangeService,
  ) {}

  // =====================================================================
  //  1. DEMANDER (Administrateur du Budget)
  // =====================================================================
  async demander(acteur: PayloadAcces, institutId: number, dto: DemanderCorrectionDto, ctx: ContexteRequete) {
    this.exigerRole(acteur, 'ADMIN_BUDGET');
    const prep = await this.preparer(institutId, dto);

    const ouverte = await this.prisma.correctionPaiement.findFirst({ where: { paiementId: dto.paiementId, statut: { in: [...OUVERTES] } }, select: { id: true } });
    if (ouverte) throw new ConflictException('Une demande de correction est déjà en cours pour ce paiement.');

    // Aperçu : la correction serait-elle acceptée ? On le sait tout de suite, pas au moment où le SGAC confirme.
    const apercu = await this.previsualiser({
      institutId, correctionId: randomUUID(), paiementId: dto.paiementId, motif: dto.motif, commentaire: dto.commentaire, cible: prep.cible, acteurId: acteur.sub,
    });
    if (!apercu.applicable) throw new ConflictException(`La correction demandée serait refusée : ${apercu.raison}`);

    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const c = await tx.correctionPaiement.create({
          data: {
            institutId, paiementId: dto.paiementId, motif: dto.motif, commentaire: dto.commentaire,
            ...(prep.cible ? { remplacement: prep.cible as unknown as Prisma.InputJsonValue } : {}),
            avant: prep.avant as unknown as Prisma.InputJsonValue, statut: 'EN_ATTENTE_DG', demandePar: acteur.sub,
          },
          select: { id: true },
        });
        await tx.decisionCorrection.create({ data: { correctionId: c.id, action: 'DEMANDE', parId: acteur.sub, parRole: acteur.role, commentaire: dto.commentaire } });
        return c.id;
      });
      await this.audit.enregistrer({
        action: 'CORRECTION_DEMANDEE', utilisateurId: acteur.sub, institutId, entite: 'corrections_paiement', entiteId: id,
        details: {
          motif: dto.motif, matricule: prep.avant.matricule, montantAvant: prep.avant.montant, devise: prep.avant.devise,
          changements: prep.cible ? prep.cible.changements.join(',') : 'annulation simple',
        },
        ...ctx,
      });
      return this.detail(acteur, institutId, id);
    } catch (erreur) {
      if (estViolationUnicite(erreur)) throw new ConflictException('Une demande de correction est déjà en cours pour ce paiement.');
      throw erreur;
    }
  }

  async retirer(acteur: PayloadAcces, institutId: number, id: string, ctx: ContexteRequete) {
    this.exigerRole(acteur, 'ADMIN_BUDGET');
    const c = await this.charger(institutId, id, acteur);
    if (c.demandePar !== acteur.sub) throw new ForbiddenException('Seul le demandeur peut retirer sa demande.');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.correctionPaiement.updateMany({ where: { id, institutId, statut: 'EN_ATTENTE_DG' }, data: { statut: 'RETIREE' } });
      if (n.count !== 1) throw new ConflictException(`Cette demande ne peut plus être retirée : elle est ${LIBELLE_STATUT[c.statut] ?? c.statut}.`);
      await tx.decisionCorrection.create({ data: { correctionId: id, action: 'RETRAIT', parId: acteur.sub, parRole: acteur.role } });
    });
    await this.audit.enregistrer({ action: 'CORRECTION_RETIREE', utilisateurId: acteur.sub, institutId, entite: 'corrections_paiement', entiteId: id, ...ctx });
    return this.detail(acteur, institutId, id);
  }

  // =====================================================================
  //  2. APPROUVER (DG) PUIS CONFIRMER (SGAC) : la confirmation EXÉCUTE
  // =====================================================================
  async approuver(acteur: PayloadAcces, institutId: number, id: string, dto: DecisionCorrectionDto, ctx: ContexteRequete) {
    this.exigerRole(acteur, 'DG');
    const c = await this.charger(institutId, id);
    this.pasSaPropreDemande(acteur, c);
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.correctionPaiement.updateMany({ where: { id, institutId, statut: 'EN_ATTENTE_DG' }, data: { statut: 'EN_ATTENTE_SGAC' } });
      if (n.count !== 1) throw new ConflictException(`Cette demande n'est plus à l'étape du DG : elle est ${LIBELLE_STATUT[c.statut] ?? c.statut}.`);
      await tx.decisionCorrection.create({ data: { correctionId: id, action: 'APPROBATION', parId: acteur.sub, parRole: acteur.role, commentaire: dto.commentaire ?? null } });
    });
    await this.audit.enregistrer({
      action: 'CORRECTION_APPROUVEE', utilisateurId: acteur.sub, institutId, entite: 'corrections_paiement', entiteId: id, details: { etape: 'DG' }, ...ctx,
    });
    return this.detail(acteur, institutId, id);
  }

  async refuser(acteur: PayloadAcces, institutId: number, id: string, dto: RefusCorrectionDto, ctx: ContexteRequete) {
    if (acteur.role === 'SUPER_ADMIN') this.exigerRole(acteur, 'DG'); // renvoie le message « corrige directement »
    if (acteur.role !== 'DG' && acteur.role !== 'SGAC') throw new ForbiddenException('Accès refusé pour votre rôle.');
    const c = await this.charger(institutId, id);
    this.pasSaPropreDemande(acteur, c);
    const attendu = acteur.role === 'DG' ? 'EN_ATTENTE_DG' : 'EN_ATTENTE_SGAC';
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.correctionPaiement.updateMany({ where: { id, institutId, statut: attendu }, data: { statut: 'REFUSEE' } });
      if (n.count !== 1) throw new ConflictException(`Cette demande n'est pas à votre étape : elle est ${LIBELLE_STATUT[c.statut] ?? c.statut}.`);
      await tx.decisionCorrection.create({ data: { correctionId: id, action: 'REFUS', parId: acteur.sub, parRole: acteur.role, commentaire: dto.motif } });
    });
    await this.audit.enregistrer({
      action: 'CORRECTION_REFUSEE', utilisateurId: acteur.sub, institutId, entite: 'corrections_paiement', entiteId: id,
      details: { etape: acteur.role, motif: dto.motif }, ...ctx,
    });
    return this.detail(acteur, institutId, id);
  }

  async confirmer(acteur: PayloadAcces, institutId: number, id: string, dto: DecisionCorrectionDto, ctx: ContexteRequete) {
    this.exigerRole(acteur, 'SGAC');
    const c = await this.charger(institutId, id);
    this.pasSaPropreDemande(acteur, c);

    // Une seule transaction : le statut, le paiement annulé, le remplacement, les écritures de caisse, les reçus.
    // Si une règle bloque, TOUT est annulé et la demande reste à l'étape du SGAC.
    const execution = await this.prisma.$transaction(
      async (tx) => {
        const n = await tx.correctionPaiement.updateMany({ where: { id, institutId, statut: 'EN_ATTENTE_SGAC' }, data: { statut: 'EXECUTEE', executeLe: new Date() } });
        if (n.count !== 1) throw new ConflictException(`Cette demande n'est pas à l'étape du SGAC : elle est ${LIBELLE_STATUT[c.statut] ?? c.statut}.`);
        const r = await this.appliquer(tx, {
          institutId, correctionId: id, paiementId: c.paiementId, motif: c.motif, commentaire: c.commentaire,
          cible: (c.remplacement as unknown as CibleStockee | null) ?? null, acteurId: acteur.sub,
        });
        if (r.remplacant) await tx.correctionPaiement.update({ where: { id }, data: { paiementRemplacantId: r.remplacant.id } });
        await tx.decisionCorrection.create({ data: { correctionId: id, action: 'CONFIRMATION', parId: acteur.sub, parRole: acteur.role, commentaire: dto.commentaire ?? null } });
        return r;
      },
      { timeout: 20_000, maxWait: 5_000 },
    );
    await this.audit.enregistrer({
      action: 'CORRECTION_EXECUTEE', utilisateurId: acteur.sub, institutId, entite: 'corrections_paiement', entiteId: id,
      details: {
        motif: c.motif, paiementAnnule: execution.paiementAnnule.id, ancienRecu: execution.paiementAnnule.recuNumero, nouveauPaiement: execution.remplacant?.id ?? null,
        nouveauRecu: execution.nouveauRecu?.numero ?? null,
      },
      ...ctx,
    });
    return { ...(await this.detail(acteur, institutId, id)), execution };
  }

  // =====================================================================
  //  3. CORRECTION DIRECTE (Super Admin) : sans circuit, avec motif obligatoire
  // =====================================================================
  async directe(acteur: PayloadAcces, institutId: number, dto: DemanderCorrectionDto, ctx: ContexteRequete) {
    if (acteur.role !== 'SUPER_ADMIN') throw new ForbiddenException('Accès refusé pour votre rôle.');
    const prep = await this.preparer(institutId, dto);
    const id = randomUUID();
    const execution = await this.prisma.$transaction(
      async (tx) => {
        await tx.correctionPaiement.create({
          data: {
            id, institutId, paiementId: dto.paiementId, motif: dto.motif, commentaire: dto.commentaire,
            ...(prep.cible ? { remplacement: prep.cible as unknown as Prisma.InputJsonValue } : {}),
            avant: prep.avant as unknown as Prisma.InputJsonValue, statut: 'EXECUTEE', directe: true, demandePar: acteur.sub, executeLe: new Date(),
          },
        });
        // Les demandes encore ouvertes pour ce paiement n'ont plus d'objet : on les clôt
        const ouvertes = await tx.correctionPaiement.findMany({ where: { paiementId: dto.paiementId, statut: { in: [...OUVERTES] } }, select: { id: true } });
        for (const o of ouvertes) {
          await tx.correctionPaiement.update({ where: { id: o.id }, data: { statut: 'REFUSEE' } });
          await tx.decisionCorrection.create({
            data: { correctionId: o.id, action: 'REFUS', parId: acteur.sub, parRole: acteur.role, commentaire: 'Remplacée par une correction directe du Super Admin.' },
          });
        }
        const r = await this.appliquer(tx, {
          institutId, correctionId: id, paiementId: dto.paiementId, motif: dto.motif, commentaire: dto.commentaire, cible: prep.cible, acteurId: acteur.sub,
        });
        if (r.remplacant) await tx.correctionPaiement.update({ where: { id }, data: { paiementRemplacantId: r.remplacant.id } });
        await tx.decisionCorrection.create({ data: { correctionId: id, action: 'EXECUTION_DIRECTE', parId: acteur.sub, parRole: acteur.role, commentaire: dto.commentaire } });
        return r;
      },
      { timeout: 20_000, maxWait: 5_000 },
    );
    await this.audit.enregistrer({
      action: 'CORRECTION_DIRECTE', utilisateurId: acteur.sub, institutId, entite: 'corrections_paiement', entiteId: id,
      details: {
        motif: dto.motif, paiementAnnule: execution.paiementAnnule.id, ancienRecu: execution.paiementAnnule.recuNumero, nouveauPaiement: execution.remplacant?.id ?? null,
        nouveauRecu: execution.nouveauRecu?.numero ?? null,
      },
      ...ctx,
    });
    return { ...(await this.detail(acteur, institutId, id)), execution };
  }

  // =====================================================================
  //  4. LECTURES : liste, détail, aperçu, compteurs
  // =====================================================================
  async lister(acteur: PayloadAcces, institutId: number, f: ListerCorrectionsDto) {
    const filtres: Prisma.CorrectionPaiementWhereInput[] = [];
    if (acteur.role === 'ADMIN_BUDGET') filtres.push({ demandePar: acteur.sub }); // le Budget ne voit que SES demandes
    if (f.statut) filtres.push({ statut: f.statut });
    if (f.paiementId) filtres.push({ paiementId: f.paiementId });
    if (f.enRetard) filtres.push({ statut: { in: [...OUVERTES] }, demandeLe: { lt: new Date(Date.now() - DELAI_RAPPEL_JOURS * MS_JOUR) } });
    if (f.q) {
      filtres.push({
        paiement: {
          etudiant: {
            OR: [
              { matricule: { contains: f.q, mode: 'insensitive' } }, { nom: { contains: f.q, mode: 'insensitive' } },
              { postnom: { contains: f.q, mode: 'insensitive' } }, { prenom: { contains: f.q, mode: 'insensitive' } },
            ],
          },
        },
      });
    }
    const where: Prisma.CorrectionPaiementWhereInput = { institutId, AND: filtres };
    const [total, lignes] = await Promise.all([
      this.prisma.correctionPaiement.count({ where }),
      this.prisma.correctionPaiement.findMany({ where, select: CHAMPS_CORRECTION, orderBy: { demandeLe: 'desc' }, skip: (f.page - 1) * f.limite, take: f.limite }),
    ]);
    return reponsePaginee(await this.presenter(lignes), total, f.page, f.limite);
  }

  async detail(acteur: PayloadAcces, institutId: number, id: string) {
    const c = await this.charger(institutId, id, acteur);
    const [vue] = await this.presenter([c]);
    if (!vue) throw new NotFoundException('Demande de correction introuvable.');
    return vue;
  }

  /** Simule l'exécution (puis annule tout) : DG et SGAC savent AVANT de décider si la correction passerait. */
  async apercu(institutId: number, id: string, acteur: PayloadAcces) {
    const c = await this.charger(institutId, id);
    if (c.statut !== 'EN_ATTENTE_DG' && c.statut !== 'EN_ATTENTE_SGAC') {
      return { applicable: false as const, raison: `Cette demande est ${LIBELLE_STATUT[c.statut] ?? c.statut}.` };
    }
    return this.previsualiser({
      institutId, correctionId: c.id, paiementId: c.paiementId, motif: c.motif, commentaire: c.commentaire,
      cible: (c.remplacement as unknown as CibleStockee | null) ?? null, acteurId: acteur.sub,
    });
  }

  /** Les compteurs des badges : à traiter par étape, et ceux en attente depuis 3 jours ou plus. */
  async resume(acteur: PayloadAcces, institutId: number) {
    const base: Prisma.CorrectionPaiementWhereInput = { institutId, ...(acteur.role === 'ADMIN_BUDGET' ? { demandePar: acteur.sub } : {}) };
    const seuil = new Date(Date.now() - DELAI_RAPPEL_JOURS * MS_JOUR);
    const [dg, dgRetard, sgac, sgacRetard, refusees] = await Promise.all([
      this.prisma.correctionPaiement.count({ where: { ...base, statut: 'EN_ATTENTE_DG' } }),
      this.prisma.correctionPaiement.count({ where: { ...base, statut: 'EN_ATTENTE_DG', demandeLe: { lt: seuil } } }),
      this.prisma.correctionPaiement.count({ where: { ...base, statut: 'EN_ATTENTE_SGAC' } }),
      this.prisma.correctionPaiement.count({ where: { ...base, statut: 'EN_ATTENTE_SGAC', demandeLe: { lt: seuil } } }),
      acteur.role === 'ADMIN_BUDGET'
        ? this.prisma.correctionPaiement.count({ where: { ...base, statut: 'REFUSEE', demandeLe: { gte: new Date(Date.now() - 14 * MS_JOUR) } } })
        : Promise.resolve(0),
    ]);
    return {
      delaiRappelJours: DELAI_RAPPEL_JOURS,
      enAttenteDg: { nombre: dg, enRetard: dgRetard },
      enAttenteSgac: { nombre: sgac, enRetard: sgacRetard },
      aTraiter: acteur.role === 'DG' ? dg : acteur.role === 'SGAC' ? sgac : dg + sgac,
      refuseesRecentes: refusees,
    };
  }

  // =====================================================================
  //  L'EXÉCUTION : dans la transaction de l'appelant
  // =====================================================================
  private async previsualiser(e: EntreeExecution): Promise<{ applicable: true; resultat: ResultatExecution } | { applicable: false; raison: string }> {
    try {
      await this.prisma.$transaction(
        async (tx) => {
          throw new ApercuTermine(await this.appliquer(tx, e)); // on arrive au bout, puis on annule tout
        },
        { timeout: 20_000, maxWait: 5_000 },
      );
      return { applicable: false, raison: "L'aperçu n'a pas pu aboutir." };
    } catch (erreur) {
      if (erreur instanceof ApercuTermine) return { applicable: true, resultat: erreur.resultat };
      if (erreur instanceof HttpException) return { applicable: false, raison: messageDe(erreur) };
      throw erreur;
    }
  }

  /**
   * 1) annule le paiement d'origine (ligne inverse dans le journal de caisse) ;
   * 2) enregistre le paiement de remplacement avec TOUTES les règles des paiements (revérifiées maintenant) ;
   * 3) émet le nouveau reçu et le relie à l'ancien.
   * Les lignes de caisse sont écrites à l'instant de l'exécution : donc après la dernière clôture, jamais dans une période clôturée.
   */
  private async appliquer(tx: Db, e: EntreeExecution): Promise<ResultatExecution> {
    const orig = await tx.paiement.findFirst({ where: { id: e.paiementId, institutId: e.institutId }, select: CHAMPS_ORIGINE });
    if (!orig) throw new NotFoundException('Paiement introuvable.');
    const c = e.cible;

    // Les éléments du remplacement
    let cibleCtx: {
      etudiant: { id: string; matricule: string | null };
      frais: { id: string; libelle: string; devise: CodeDevise; anneeId: number; classeId: number | null; filiereId: number | null; categorie: { code: string } };
      inscription: { id: string; classe: { id: number; filiereId: number } };
    } | null = null;
    if (c) {
      const etudiant = await tx.etudiant.findFirst({ where: { institutId: e.institutId, matricule: c.matricule, supprimeLe: null }, select: { id: true, matricule: true } });
      if (!etudiant) throw new NotFoundException("Étudiant du remplacement introuvable.");
      const frais = await tx.frais.findFirst({
        where: { id: c.fraisId, institutId: e.institutId, actif: true },
        select: { id: true, libelle: true, devise: true, anneeId: true, classeId: true, filiereId: true, categorie: { select: { code: true } } },
      });
      if (!frais) throw new NotFoundException('Frais du remplacement introuvable ou désactivé.');
      const inscription = await tx.inscription.findFirst({
        where: { etudiantId: etudiant.id, anneeId: frais.anneeId, institutId: e.institutId, annuleeLe: null },
        select: { id: true, classe: { select: { id: true, filiereId: true } } },
      });
      if (!inscription) throw new ConflictException("Cet étudiant n'est pas inscrit pour l'année de ce frais.");
      if (!this.paiements.fraisConcerne(frais, inscription.classe)) throw new ConflictException('Ce frais ne concerne pas la classe de cet étudiant.');
      cibleCtx = { etudiant, frais, inscription };
    }

    // Verrou : les inscriptions concernées, toujours dans le même ordre (pas d'interblocage)
    const ids = [...new Set([orig.inscriptionId, cibleCtx ? cibleCtx.inscription.id : null].filter((x): x is string => x !== null))].sort();
    await tx.$queryRaw`SELECT id FROM inscriptions WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;

    const courant = await tx.paiement.findFirstOrThrow({ where: { id: orig.id }, select: { statut: true } });
    if (courant.statut !== 'VALIDE') throw new ConflictException(courant.statut === 'ANNULE' ? 'Ce paiement a déjà été annulé.' : "Ce paiement n'est plus validé.");

    // 1. Annuler le paiement d'origine
    const maintenant = new Date();
    await tx.paiement.update({
      where: { id: orig.id },
      data: { statut: 'ANNULE', annuleLe: maintenant, annulePar: e.acteurId, motifAnnulation: couper(`Correction (${LIBELLES_MOTIF[e.motif]}) : ${e.commentaire}`) },
    });
    const ancienRecu = await tx.recu.findFirst({ where: { paiementId: orig.id, statut: 'VALIDE' }, select: { id: true, numero: true } });
    const matriculeOrigine = orig.etudiant.matricule ?? '';
    const ecritures: ResultatExecution['ecritures'] = [];
    await this.paiements.ecrireMouvement(tx, {
      institutId: e.institutId, anneeId: orig.anneeId, sens: 'SORTIE', type: 'ANNULATION_ENCAISSEMENT', montant: decimalVersTexte(orig.montant),
      devise: orig.devise, mode: orig.mode, compteBancaireId: orig.compteBancaireId, paiementId: orig.id,
      libelle: `Annulation (correction) ${orig.frais.libelle} - ${matriculeOrigine}`, operationLe: maintenant, creePar: e.acteurId,
    });
    ecritures.push({ type: 'ANNULATION_ENCAISSEMENT', sens: 'SORTIE', montant: decimalVersTexte(orig.montant), devise: orig.devise, mode: orig.mode });
    const resultat: ResultatExecution = {
      paiementAnnule: { id: orig.id, montant: decimalVersTexte(orig.montant), devise: orig.devise, mode: orig.mode, recuNumero: ancienRecu ? ancienRecu.numero : null },
      remplacant: null, nouveauRecu: null, ecritures,
    };
    if (!c || !cibleCtx) return resultat; // annulation simple

    // 2. Le paiement de remplacement, avec les règles des paiements (le paiement d'origine, annulé, ne compte plus)
    if (c.compteBancaireId) {
      const compte = await tx.compteBancaire.findFirst({ where: { id: c.compteBancaireId, institutId: e.institutId, actif: true }, select: { devise: true } });
      if (!compte) throw new BadRequestException('Compte bancaire introuvable ou désactivé.');
      if (compte.devise !== c.devise) throw new BadRequestException(`Le compte choisi est en ${compte.devise} : le paiement doit être fait dans cette devise.`);
    }
    if (c.reference) {
      const doublon = await tx.paiement.findFirst({ where: { institutId: e.institutId, mode: c.mode, reference: c.reference, statut: { not: 'ANNULE' } }, select: { id: true } });
      if (doublon) throw new ConflictException('Cette référence est déjà enregistrée pour un autre paiement.');
    }

    const { etudiant, frais, inscription } = cibleCtx;
    const situation = await this.paiements.situationEtudiant(tx, e.institutId, etudiant.id, frais.anneeId);
    const visee = situation?.frais.find((f) => f.id === frais.id);
    if (!situation || !visee) throw new ConflictException("Ce frais ne s'applique pas à cet étudiant (frais d'inscription d'un autre type ?).");
    const estEntree = frais.categorie.code === situation.codeEntree;
    if (!estEntree && !situation.inscriptionValidee) throw new ConflictException("Les frais d'inscription doivent d'abord être soldés avant tout autre paiement.");
    const disponible = visee.situation.disponibleCentimes;
    if (disponible === 0) throw new ConflictException('Ce frais est déjà soldé, ou entièrement couvert par des paiements en attente.');

    // Le taux : celui du paiement d'origine (le remplacement corrige la même opération) ; à défaut, celui du jour
    const conversion = c.devise !== frais.devise;
    let tauxChangeId: number | null = null;
    let tauxNombre: number | null = null;
    if (conversion) {
      if (orig.tauxChange) {
        tauxChangeId = orig.tauxChange.id;
        tauxNombre = Number(orig.tauxChange.taux.toFixed(6));
      } else {
        const t = await this.taux.tauxA(e.institutId, maintenant);
        if (!t) throw new ConflictException("Aucun taux de change n'est défini : le DG ou l'Administrateur du Budget doit d'abord en fixer un.");
        tauxChangeId = t.id;
        tauxNombre = Number(t.taux.toFixed(6));
      }
    }
    const recu = c.montantCentimes;
    let credite = conversion && tauxNombre !== null ? convertirCentimes(recu, c.devise, frais.devise, tauxNombre) : recu;
    if (credite < 1) throw new BadRequestException('Montant trop faible : il ne représente pas un centime du frais.');
    if (credite > disponible) {
      const surplus = credite - disponible;
      if (!conversion || surplus > TOLERANCE_ARRONDI[frais.devise]) {
        const aDemander = conversion && tauxNombre !== null ? montantADemander(disponible, frais.devise, c.devise, tauxNombre) : disponible;
        throw new ConflictException(
          `Montant trop élevé : il reste ${centimesVersTexte(disponible)} ${frais.devise} à payer pour ce frais (soit ${centimesVersTexte(aDemander)} ${c.devise}).`,
        );
      }
      credite = disponible; // simple écart d'arrondi de conversion
    }
    if (estEntree && credite !== disponible) {
      const aDemander = conversion && tauxNombre !== null ? montantADemander(disponible, frais.devise, c.devise, tauxNombre) : disponible;
      throw new BadRequestException(`Les frais d'inscription se paient en une seule fois : ${centimesVersTexte(disponible)} ${frais.devise} (soit ${centimesVersTexte(aDemander)} ${c.devise}).`);
    }

    // Le remplacement garde la date du paiement d'origine et son caissier ; la correction le valide
    const nouveau = await tx.paiement.create({
      data: {
        institutId: e.institutId, anneeId: frais.anneeId, etudiantId: etudiant.id, inscriptionId: inscription.id, fraisId: frais.id,
        montant: recu / 100, devise: c.devise, tauxChangeId, montantFrais: credite / 100, compteBancaireId: c.compteBancaireId, mode: c.mode, reference: c.reference,
        statut: 'VALIDE', payeLe: orig.payeLe, valideLe: maintenant, validePar: e.acteurId, cleIdempotence: `corr-${e.correctionId}`, creePar: orig.creePar ?? e.acteurId,
      },
      select: { id: true, montant: true, devise: true, montantFrais: true, mode: true, reference: true },
    });
    await this.paiements.ecrireMouvement(tx, {
      institutId: e.institutId, anneeId: frais.anneeId, sens: 'ENTREE', type: 'ENCAISSEMENT', montant: decimalVersTexte(nouveau.montant), devise: c.devise,
      mode: c.mode, compteBancaireId: c.compteBancaireId, paiementId: nouveau.id,
      libelle: `Encaissement (correction) ${frais.libelle} - ${etudiant.matricule ?? ''}`, operationLe: maintenant, creePar: e.acteurId,
    });
    ecritures.push({ type: 'ENCAISSEMENT', sens: 'ENTREE', montant: decimalVersTexte(nouveau.montant), devise: c.devise, mode: c.mode });

    // 3. Le nouveau reçu (au nom du caissier d'origine), relié à l'ancien
    await this.paiements.emettreRecu(tx, e.institutId, nouveau.id, orig.creePar ?? e.acteurId);
    const nouveauRecu = await tx.recu.findFirst({ where: { paiementId: nouveau.id, statut: 'VALIDE' }, select: { id: true, numero: true } });
    if (ancienRecu && nouveauRecu) await tx.recu.update({ where: { id: ancienRecu.id }, data: { statut: 'REMPLACE', remplaceParId: nouveauRecu.id } });

    resultat.remplacant = {
      id: nouveau.id, matricule: etudiant.matricule ?? '', frais: frais.libelle, montant: decimalVersTexte(nouveau.montant), devise: c.devise,
      montantFrais: decimalVersTexte(nouveau.montantFrais), deviseFrais: frais.devise, mode: c.mode, reference: c.reference,
      taux: tauxNombre !== null ? tauxNombre.toFixed(6) : null,
    };
    resultat.nouveauRecu = nouveauRecu ? { id: nouveauRecu.id, numero: nouveauRecu.numero } : null;
    return resultat;
  }

  // =====================================================================
  //  OUTILS PRIVÉS
  // =====================================================================
  private exigerRole(acteur: PayloadAcces, role: 'DG' | 'SGAC' | 'ADMIN_BUDGET'): void {
    if (acteur.role === 'SUPER_ADMIN') throw new ConflictException('Le Super Admin corrige directement (POST /corrections/directe) : il ne passe pas par le circuit.');
    if (acteur.role !== role) throw new ForbiddenException('Accès refusé pour votre rôle.');
  }

  private pasSaPropreDemande(acteur: PayloadAcces, c: { demandePar: string }): void {
    if (c.demandePar === acteur.sub) throw new ForbiddenException('Vous ne pouvez pas traiter votre propre demande.');
  }

  /** Le paiement d'origine, le remplacement fusionné et validé, l'instantané « avant ». */
  private async preparer(institutId: number, dto: DemanderCorrectionDto) {
    const p = await this.prisma.paiement.findFirst({ where: { id: dto.paiementId, institutId }, select: CHAMPS_ORIGINE });
    if (!p) throw new NotFoundException('Paiement introuvable.');
    if (p.statut !== 'VALIDE') {
      throw new ConflictException(
        p.statut === 'ANNULE' ? 'Ce paiement est déjà annulé.' : "Ce paiement n'est pas encore validé : un paiement en attente s'annule directement (POST /paiements/:id/annuler).",
      );
    }
    const verdict = verifierDemande(dto.motif, origineDe(p), dto.remplacement ?? null);
    if (verdict.erreur) throw new BadRequestException(verdict.erreur);
    const cible: CibleStockee | null = verdict.cible ? { ...verdict.cible, changements: verdict.changements } : null;
    const avant: AvantStocke = {
      matricule: p.etudiant.matricule ?? '', etudiant: nomComplet(p.etudiant), frais: p.frais.libelle, fraisId: p.fraisId, montant: decimalVersTexte(p.montant),
      devise: p.devise, montantFrais: decimalVersTexte(p.montantFrais), deviseFrais: p.frais.devise, mode: p.mode, reference: p.reference,
      compteBancaireId: p.compteBancaireId, payeLe: p.payeLe.toISOString(),
    };
    return { cible, avant };
  }

  private async charger(institutId: number, id: string, acteur?: PayloadAcces): Promise<CorrectionLue> {
    const c = await this.prisma.correctionPaiement.findFirst({
      where: { id, institutId, ...(acteur && acteur.role === 'ADMIN_BUDGET' ? { demandePar: acteur.sub } : {}) },
      select: CHAMPS_CORRECTION,
    });
    if (!c) throw new NotFoundException('Demande de correction introuvable.');
    return c;
  }

  /** Mise en forme : les noms, les numéros de reçu, la durée d'attente. */
  private async presenter(lignes: CorrectionLue[]) {
    if (lignes.length === 0) return [];
    const utilisateurs = new Set<string>();
    const paiements = new Set<string>();
    for (const c of lignes) {
      utilisateurs.add(c.demandePar);
      c.decisions.forEach((d) => utilisateurs.add(d.parId));
      paiements.add(c.paiementId);
      if (c.paiementRemplacantId) paiements.add(c.paiementRemplacantId);
    }
    const [noms, recus] = await Promise.all([
      this.prisma.utilisateur.findMany({ where: { id: { in: [...utilisateurs] } }, select: { id: true, nomUtilisateur: true, nom: true, postnom: true, prenom: true } }),
      this.prisma.recu.findMany({ where: { paiementId: { in: [...paiements] } }, select: { id: true, numero: true, paiementId: true } }),
    ]);
    const par = (id: string) => {
      const u = noms.find((x) => x.id === id);
      return u ? { nomUtilisateur: u.nomUtilisateur, nom: nomComplet(u) } : null;
    };
    const recuDe = (paiementId: string | null) => {
      const r = paiementId ? recus.find((x) => x.paiementId === paiementId) : undefined;
      return r ? { id: r.id, numero: r.numero } : null;
    };

    return lignes.map((c) => {
      const avant = c.avant as unknown as AvantStocke;
      const cible = (c.remplacement as unknown as CibleStockee | null) ?? null;
      const ouverte = c.statut === 'EN_ATTENTE_DG' || c.statut === 'EN_ATTENTE_SGAC';
      const jours = Math.floor((Date.now() - c.demandeLe.getTime()) / MS_JOUR);
      return {
        id: c.id,
        statut: c.statut,
        etape: c.statut === 'EN_ATTENTE_DG' ? 'DG' : c.statut === 'EN_ATTENTE_SGAC' ? 'SGAC' : null,
        directe: c.directe,
        motif: c.motif,
        libelleMotif: LIBELLES_MOTIF[c.motif],
        commentaire: c.commentaire,
        paiement: {
          id: c.paiementId, matricule: avant.matricule, etudiant: avant.etudiant, frais: avant.frais, montant: avant.montant, devise: avant.devise,
          mode: avant.mode, reference: avant.reference, recu: recuDe(c.paiementId),
        },
        remplacement: cible
          ? {
              matricule: cible.matricule, fraisId: cible.fraisId, montant: centimesVersTexte(cible.montantCentimes), devise: cible.devise, mode: cible.mode,
              reference: cible.reference, compteBancaireId: cible.compteBancaireId, changements: cible.changements,
            }
          : null,
        demande: { par: par(c.demandePar), le: c.demandeLe.toISOString(), joursEnAttente: ouverte ? jours : null, aRappeler: ouverte && jours >= DELAI_RAPPEL_JOURS },
        decisions: c.decisions.map((d) => ({ action: d.action, par: par(d.parId), role: d.parRole, commentaire: d.commentaire, le: d.decideLe.toISOString() })),
        resultat:
          c.statut === 'EXECUTEE'
            ? { executeLe: c.executeLe ? c.executeLe.toISOString() : null, paiementRemplacantId: c.paiementRemplacantId, ancienRecu: recuDe(c.paiementId), nouveauRecu: recuDe(c.paiementRemplacantId) }
            : null,
      };
    });
  }
}