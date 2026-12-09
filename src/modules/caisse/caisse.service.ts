import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { ContexteRequete } from '../auth/auth.types.js';
import { reponsePaginee } from '../../common/dto/pagination.dto.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { centimesVersTexte, decimalVersCentimes, decimalVersTexte, versCentimes, type CodeDevise } from '../../common/utils/argent.js';
import { lireDateIso, versTexteDate } from '../../common/utils/dates.js';
import { estViolationUnicite } from '../../common/utils/erreurs-prisma.js';
import { fenetreDuJour } from '../../common/utils/jour-kinshasa.js';
import { dateDuJour } from '../paiements/calculs-paiement.js';
import type { AjustementDto, CloturerDto, ListerCloturesDto, OuvertureDto } from './dto/caisse.dto.js';

type Db = Prisma.TransactionClient;

const masquer = (numero: string): string => `****${numero.slice(-4)}`;
const DEVISES: CodeDevise[] = ['USD', 'FC'];

const CHAMPS_CLOTURE = {
  id: true, jour: true, coupureLe: true, note: true, creePar: true, creeLe: true,
  lignes: { select: { devise: true, attendu: true, compte: true, ecart: true }, orderBy: { devise: 'asc' } },
} satisfies Prisma.ClotureCaisseSelect;
type ClotureLue = Prisma.ClotureCaisseGetPayload<{ select: typeof CHAMPS_CLOTURE }>;

/** voirEcart = false : l'Administrateur du Budget compte « à l'aveugle » et ne voit ni l'attendu ni l'écart. */
function presenterCloture(c: ClotureLue, voirEcart: boolean) {
  return {
    id: c.id,
    jour: versTexteDate(c.jour),
    coupureLe: c.coupureLe.toISOString(),
    note: c.note,
    cloturePar: c.creePar,
    creeLe: c.creeLe.toISOString(),
    lignes: c.lignes.map((l) => ({
      devise: l.devise,
      compte: decimalVersTexte(l.compte),
      ...(voirEcart ? { attendu: decimalVersTexte(l.attendu), ecart: decimalVersTexte(l.ecart) } : {}),
    })),
    ...(voirEcart ? { avecEcart: c.lignes.some((l) => decimalVersCentimes(l.ecart) !== 0) } : {}),
  };
}

@Injectable()
export class CaisseService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // =====================================================================
  //  SOLDES : calculés UNIQUEMENT à partir du journal de caisse
  // =====================================================================
  async soldes(institutId: number) {
    const groupes = await this.prisma.mouvementCaisse.groupBy({
      by: ['devise', 'mode', 'compteBancaireId', 'sens'], where: { institutId }, _sum: { montant: true },
    });
    const ids = [...new Set(groupes.map((g) => g.compteBancaireId).filter((x): x is string => x !== null))];
    const comptes = ids.length > 0
      ? await this.prisma.compteBancaire.findMany({ where: { id: { in: ids }, institutId }, select: { id: true, banque: true, numeroCompte: true } })
      : [];

    const poches = new Map<string, { devise: CodeDevise; mode: string; compteId: string | null; entrees: number; sorties: number }>();
    for (const g of groupes) {
      const cle = `${g.devise}|${g.mode}|${g.compteBancaireId ?? ''}`;
      const p = poches.get(cle) ?? { devise: g.devise, mode: g.mode, compteId: g.compteBancaireId, entrees: 0, sorties: 0 };
      const centimes = g._sum.montant ? decimalVersCentimes(g._sum.montant) : 0;
      if (g.sens === 'ENTREE') p.entrees += centimes; else p.sorties += centimes;
      poches.set(cle, p);
    }

    const lignes = [...poches.values()].sort((a, b) => `${a.devise}${a.mode}${a.compteId ?? ''}`.localeCompare(`${b.devise}${b.mode}${b.compteId ?? ''}`));
    const totaux = new Map<CodeDevise, number>();
    for (const p of lignes) totaux.set(p.devise, (totaux.get(p.devise) ?? 0) + p.entrees - p.sorties);

    return {
      poches: lignes.map((p) => {
        const compte = p.compteId ? comptes.find((c) => c.id === p.compteId) : undefined;
        return {
          devise: p.devise, mode: p.mode,
          compte: compte ? { id: compte.id, banque: compte.banque, numero: masquer(compte.numeroCompte) } : null,
          entrees: centimesVersTexte(p.entrees), sorties: centimesVersTexte(p.sorties), solde: centimesVersTexte(p.entrees - p.sorties),
          negatif: p.entrees - p.sorties < 0, // un solde négatif signale un solde d'ouverture manquant ou une erreur
        };
      }),
      totaux: [...totaux.entries()].map(([devise, centimes]) => ({ devise, solde: centimesVersTexte(centimes) })),
    };
  }

  // =====================================================================
  //  SOLDES D'OUVERTURE (DG, Super Admin) ET AJUSTEMENTS (Super Admin)
  // =====================================================================
  async ouvertures(institutId: number) {
    const lignes = await this.prisma.mouvementCaisse.findMany({
      where: { institutId, type: 'OUVERTURE' }, orderBy: { operationLe: 'asc' },
      select: { id: true, devise: true, mode: true, montant: true, operationLe: true, creePar: true, compteBancaire: { select: { id: true, banque: true, numeroCompte: true } } },
    });
    return lignes.map((l) => ({
      id: l.id, devise: l.devise, mode: l.mode, montant: decimalVersTexte(l.montant), operationLe: l.operationLe.toISOString(), creePar: l.creePar,
      compte: l.compteBancaire ? { id: l.compteBancaire.id, banque: l.compteBancaire.banque, numero: masquer(l.compteBancaire.numeroCompte) } : null,
    }));
  }

  async creerOuverture(acteur: PayloadAcces, institutId: number, dto: OuvertureDto, ctx: ContexteRequete) {
    await this.verifierPoche(institutId, dto.mode, dto.devise, dto.compteBancaireId);
    const maintenant = new Date();
    const m = await this.prisma.$transaction(async (tx) => {
      await this.verrouiller(tx, institutId, 7002);
      const deja = await tx.mouvementCaisse.findFirst({
        where: { institutId, type: 'OUVERTURE', mode: dto.mode, devise: dto.devise, compteBancaireId: dto.compteBancaireId ?? null }, select: { id: true },
      });
      if (deja) throw new ConflictException("Cette caisse a déjà un solde d'ouverture : une erreur se corrige par un ajustement du Super Admin.");
      return tx.mouvementCaisse.create({
        data: {
          institutId, sens: 'ENTREE', type: 'OUVERTURE', montant: versCentimes(dto.montant) / 100, devise: dto.devise, mode: dto.mode,
          compteBancaireId: dto.compteBancaireId ?? null, libelle: "Solde d'ouverture", operationLe: maintenant, creePar: acteur.sub,
        },
        select: { id: true, type: true, sens: true, montant: true, devise: true, mode: true, compteBancaireId: true, operationLe: true },
      });
    });
    await this.audit.enregistrer({
      action: 'CAISSE_OUVERTURE', utilisateurId: acteur.sub, institutId, entite: 'mouvements_caisse', entiteId: m.id,
      details: { mode: dto.mode, devise: dto.devise, montant: decimalVersTexte(m.montant) }, ...ctx,
    });
    return { id: m.id, type: m.type, sens: m.sens, montant: decimalVersTexte(m.montant), devise: m.devise, mode: m.mode, compteBancaireId: m.compteBancaireId, operationLe: m.operationLe.toISOString() };
  }

  async creerAjustement(acteur: PayloadAcces, institutId: number, dto: AjustementDto, ctx: ContexteRequete) {
    await this.verifierPoche(institutId, dto.mode, dto.devise, dto.compteBancaireId);
    const m = await this.prisma.mouvementCaisse.create({
      data: {
        institutId, sens: dto.sens, type: 'AJUSTEMENT', montant: versCentimes(dto.montant) / 100, devise: dto.devise, mode: dto.mode,
        compteBancaireId: dto.compteBancaireId ?? null, libelle: `Ajustement - ${dto.motif}`.slice(0, 200), operationLe: new Date(), creePar: acteur.sub,
      },
      select: { id: true, type: true, sens: true, montant: true, devise: true, mode: true, compteBancaireId: true, operationLe: true },
    });
    await this.audit.enregistrer({
      action: 'CAISSE_AJUSTEMENT', utilisateurId: acteur.sub, institutId, entite: 'mouvements_caisse', entiteId: m.id,
      details: { sens: dto.sens, mode: dto.mode, devise: dto.devise, montant: decimalVersTexte(m.montant), motif: dto.motif }, ...ctx,
    });
    return { id: m.id, type: m.type, sens: m.sens, montant: decimalVersTexte(m.montant), devise: m.devise, mode: m.mode, compteBancaireId: m.compteBancaireId, operationLe: m.operationLe.toISOString() };
  }

  // =====================================================================
  //  CLÔTURE QUOTIDIENNE (Administrateur du Budget) : comptage des ESPÈCES, écart enregistré sans bloquer
  // =====================================================================
  async cloturer(acteur: PayloadAcces, institutId: number, dto: CloturerDto, ctx: ContexteRequete) {
    const aujourdhui = dateDuJour();
    const jour = dto.jour ? this.lireJour(dto.jour) : aujourdhui;
    if (jour.getTime() > aujourdhui.getTime()) throw new BadRequestException("On ne clôture pas une journée à venir.");
    const comptes = new Map<CodeDevise, number>();
    for (const l of dto.lignes) comptes.set(l.devise, versCentimes(l.montantCompte));
    if (comptes.size !== 2) throw new BadRequestException('Indiquez le montant compté en USD et en FC (0 si la caisse est vide), une seule fois chacun.');

    try {
      const cloture = await this.prisma.$transaction(async (tx) => {
        await this.verrouiller(tx, institutId, 7001); // deux clôtures simultanées s'exécutent l'une après l'autre
        if (await tx.clotureCaisse.findFirst({ where: { institutId, jour }, select: { id: true } })) throw new ConflictException('Cette journée est déjà clôturée.');
        const derniere = await tx.clotureCaisse.findFirst({
          where: { institutId }, orderBy: { coupureLe: 'desc' },
          select: { jour: true, coupureLe: true, lignes: { select: { devise: true, compte: true } } },
        });
        if (derniere && jour.getTime() <= derniere.jour.getTime()) throw new ConflictException("Une journée plus récente est déjà clôturée : on clôture dans l'ordre des jours.");

        // La clôture couvre les mouvements d'espèces entre la clôture précédente et la « coupure »
        const maintenant = new Date();
        const coupure = jour.getTime() === aujourdhui.getTime() ? maintenant : fenetreDuJour(jour).fin;
        const groupes = await tx.mouvementCaisse.groupBy({
          by: ['devise', 'sens'],
          where: { institutId, mode: 'ESPECES', operationLe: { ...(derniere ? { gt: derniere.coupureLe } : {}), lte: coupure } },
          _sum: { montant: true },
        });
        const somme = (devise: CodeDevise, sens: 'ENTREE' | 'SORTIE'): number =>
          groupes.filter((g) => g.devise === devise && g.sens === sens).reduce((s, g) => s + (g._sum.montant ? decimalVersCentimes(g._sum.montant) : 0), 0);

        const lignes = DEVISES.map((devise) => {
          const precedent = derniere?.lignes.find((l) => l.devise === devise);
          const attendu = (precedent ? decimalVersCentimes(precedent.compte) : 0) + somme(devise, 'ENTREE') - somme(devise, 'SORTIE');
          const compte = comptes.get(devise) ?? 0;
          return { devise, attendu: attendu / 100, compte: compte / 100, ecart: (compte - attendu) / 100 };
        });
        return tx.clotureCaisse.create({
          data: { institutId, jour, coupureLe: coupure, note: dto.note ?? null, creePar: acteur.sub, lignes: { create: lignes } },
          select: CHAMPS_CLOTURE,
        });
      });
      await this.audit.enregistrer({
        action: 'CAISSE_CLOTUREE', utilisateurId: acteur.sub, institutId, entite: 'clotures_caisse', entiteId: cloture.id,
        details: { jour: versTexteDate(cloture.jour), ecartUsd: decimalVersTexte(cloture.lignes.filter((l) => l.devise === 'USD')[0]?.ecart ?? 0), ecartFc: decimalVersTexte(cloture.lignes.filter((l) => l.devise === 'FC')[0]?.ecart ?? 0) }, ...ctx,
      });
      return presenterCloture(cloture, false); // comptage à l'aveugle : le Budget ne voit pas l'écart
    } catch (erreur) {
      if (estViolationUnicite(erreur)) throw new ConflictException('Cette journée est déjà clôturée.');
      throw erreur;
    }
  }

  async clotures(institutId: number, f: ListerCloturesDto) {
    const filtres: Prisma.ClotureCaisseWhereInput[] = [];
    if (f.du) filtres.push({ jour: { gte: this.lireJour(f.du) } });
    if (f.au) filtres.push({ jour: { lte: this.lireJour(f.au) } });
    if (f.avecEcart) filtres.push({ lignes: { some: { ecart: { not: 0 } } } });
    const where: Prisma.ClotureCaisseWhereInput = { institutId, AND: filtres };
    const [total, lignes] = await this.prisma.$transaction([
      this.prisma.clotureCaisse.count({ where }),
      this.prisma.clotureCaisse.findMany({ where, select: CHAMPS_CLOTURE, orderBy: { jour: 'desc' }, skip: (f.page - 1) * f.limite, take: f.limite }),
    ]);
    return reponsePaginee(lignes.map((c) => presenterCloture(c, true)), total, f.page, f.limite);
  }

  async detailCloture(institutId: number, id: string) {
    const c = await this.prisma.clotureCaisse.findFirst({ where: { id, institutId }, select: CHAMPS_CLOTURE });
    if (!c) throw new NotFoundException('Clôture introuvable.');
    return presenterCloture(c, true);
  }

  /** Ses dix dernières clôtures, sans l'attendu ni l'écart. */
  async mesClotures(acteur: PayloadAcces, institutId: number) {
    const lignes = await this.prisma.clotureCaisse.findMany({ where: { institutId, creePar: acteur.sub }, select: CHAMPS_CLOTURE, orderBy: { jour: 'desc' }, take: 10 });
    return { clotures: lignes.map((c) => presenterCloture(c, false)) };
  }

  // =====================================================================
  //  OUTILS PRIVÉS
  // =====================================================================
  /** Une « poche » : espèces, mobile money, ou UN compte bancaire (dans la même devise). */
  private async verifierPoche(institutId: number, mode: string, devise: string, compteBancaireId?: string): Promise<void> {
    if (mode === 'BANQUE') {
      if (!compteBancaireId) throw new BadRequestException('Indiquez le compte bancaire.');
      const compte = await this.prisma.compteBancaire.findFirst({ where: { id: compteBancaireId, institutId }, select: { devise: true } });
      if (!compte) throw new BadRequestException('Compte bancaire introuvable.');
      if (compte.devise !== devise) throw new BadRequestException(`Le compte choisi est en ${compte.devise} : la devise doit être la même.`);
    } else if (compteBancaireId) {
      throw new BadRequestException('Seule la banque utilise un compte bancaire.');
    }
  }

  /** Verrou léger par institut et par sujet : deux opérations identiques simultanées passent l'une après l'autre. */
  private async verrouiller(tx: Db, institutId: number, sujet: number): Promise<void> {
    await tx.$queryRaw`SELECT (pg_advisory_xact_lock(${institutId}::int, ${sujet}::int) IS NULL) AS verrou`;
  }

  private lireJour(texte: string): Date {
    const d = lireDateIso(texte);
    if (!d) throw new BadRequestException(`Date invalide : ${texte} (format AAAA-MM-JJ).`);
    return d;
  }
}