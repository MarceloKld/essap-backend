import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { ContexteRequete } from '../auth/auth.types.js';
import { reponsePaginee } from '../../common/dto/pagination.dto.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { centimesVersTexte, decimalVersCentimes, decimalVersTexte, versCentimes } from '../../common/utils/argent.js';
import { versTexteDate } from '../../common/utils/dates.js';
import { estViolationUnicite } from '../../common/utils/erreurs-prisma.js';
import { resoudreAnnee, resoudreClasse } from '../etudiants/etudiants.commun.js';
import type { CreerCategorieDto } from './dto/creer-categorie.dto.js';
import type { CreerFraisDto } from './dto/creer-frais.dto.js';
import type { ApplicablesDto, ListerFraisDto } from './dto/lister-frais.dto.js';
import type { ModifierFraisDto } from './dto/modifier-frais.dto.js';
import type { PlanTranchesDto } from './dto/tranche.dto.js';
import { normaliserPlan, type TranchePlan } from './plan.js';

const CHAMPS_FRAIS = {
  id: true, libelle: true, description: true, montantTotal: true, devise: true, actif: true, creeLe: true,
  categorie: { select: { code: true, libelle: true, nature: true } },
  filiere: { select: { code: true, libelle: true } },
  classe: { select: { code: true, libelle: true } },
  annee: { select: { id: true, libelle: true } },
  _count: { select: { tranches: true } },
} satisfies Prisma.FraisSelect;
type FraisLu = Prisma.FraisGetPayload<{ select: typeof CHAMPS_FRAIS }>;

const CHAMPS_TRANCHE = {
  id: true, parentId: true, numero: true, libelle: true, montant: true, debutLe: true, echeanceLe: true,
} satisfies Prisma.TrancheSelect;
type TrancheLue = Prisma.TrancheGetPayload<{ select: typeof CHAMPS_TRANCHE }>;

const dateTexte = (d: Date | null): string | null => (d ? versTexteDate(d) : null);

const ligneTranche = (t: TrancheLue) => ({
  id: t.id, numero: t.numero, libelle: t.libelle, montant: decimalVersTexte(t.montant),
  debutLe: dateTexte(t.debutLe), echeanceLe: dateTexte(t.echeanceLe),
});

/** Les tranches sont stockées « à plat » (parent_id) : on reconstruit l'arbre tranche -> sous-tranches. */
function arbreTranches(lignes: TrancheLue[]) {
  const triees = [...lignes].sort((a, b) => a.numero - b.numero);
  return triees
    .filter((t) => t.parentId === null)
    .map((racine) => ({ ...ligneTranche(racine), sousTranches: triees.filter((t) => t.parentId === racine.id).map(ligneTranche) }));
}

function presenterFrais(f: FraisLu, tranches?: TrancheLue[]) {
  const { _count, annee, ...reste } = f;
  return {
    ...reste,
    montantTotal: decimalVersTexte(f.montantTotal),
    portee: f.classe ? 'CLASSE' : f.filiere ? 'FILIERE' : 'TOUTES',
    anneeId: annee.id,
    anneeLibelle: annee.libelle,
    aUnPlan: _count.tranches > 0,
    ...(tranches ? { tranches: arbreTranches(tranches) } : {}),
  };
}

/** Les frais sont PROPRES À CHAQUE INSTITUT : toute requête est filtrée par institutId. */
@Injectable()
export class FraisService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // =====================================================================
  //  CATÉGORIES (communes à tous les instituts)
  // =====================================================================
  categories() {
    return this.prisma.categorieFrais.findMany({
      where: { actif: true },
      orderBy: [{ nature: 'asc' }, { id: 'asc' }],
      select: { code: true, libelle: true, nature: true },
    });
  }

  async creerCategorie(acteur: PayloadAcces, dto: CreerCategorieDto, ctx: ContexteRequete) {
    try {
      const categorie = await this.prisma.categorieFrais.create({
        data: { code: dto.code, libelle: dto.libelle, nature: dto.nature },
        select: { code: true, libelle: true, nature: true },
      });
      await this.audit.enregistrer({
        action: 'CATEGORIE_FRAIS_CREEE', utilisateurId: acteur.sub, entite: 'categories_frais', entiteId: dto.code,
        details: { nature: dto.nature }, ...ctx,
      });
      return categorie;
    } catch (erreur) {
      if (estViolationUnicite(erreur)) throw new ConflictException('Ce code de catégorie existe déjà.');
      throw erreur;
    }
  }

  // =====================================================================
  //  LECTURE
  // =====================================================================
  async lister(institutId: number, f: ListerFraisDto) {
    const annee = await this.lireAnnee(institutId, f.anneeId);
    const filtres: Prisma.FraisWhereInput[] = [];
    if (annee) filtres.push({ anneeId: annee.id });
    if (f.nature) filtres.push({ categorie: { nature: f.nature } });
    if (f.categorieCode) filtres.push({ categorie: { code: f.categorieCode } });
    if (f.actif !== undefined) filtres.push({ actif: f.actif });
    if (f.q) filtres.push({ libelle: { contains: f.q, mode: 'insensitive' } });
    if (f.classeCode) {
      const classe = await resoudreClasse(this.prisma, institutId, f.classeCode, f.filiereCode);
      filtres.push(this.pourClasse(classe));
    } else if (f.filiereCode) {
      filtres.push({ OR: [{ filiere: { code: f.filiereCode } }, { filiereId: null }] });
    }

    const where: Prisma.FraisWhereInput = { institutId, AND: filtres };
    const [total, lignes] = await this.prisma.$transaction([
      this.prisma.frais.count({ where }),
      this.prisma.frais.findMany({
        where,
        select: CHAMPS_FRAIS,
        orderBy: [{ categorie: { nature: 'asc' } }, { id: 'asc' }],
        skip: (f.page - 1) * f.limite,
        take: f.limite,
      }),
    ]);
    return reponsePaginee(lignes.map((l) => presenterFrais(l)), total, f.page, f.limite);
  }

  /** Tous les frais actifs qui s'appliquent à UNE classe : ceux de la classe, de sa filière, et ceux de « toutes les classes ». */
  async applicables(institutId: number, q: ApplicablesDto) {
    const annee = await this.lireAnnee(institutId, q.anneeId);
    if (!annee) throw new NotFoundException("Aucune année scolaire active : précisez l'année (anneeId).");
    const classe = await resoudreClasse(this.prisma, institutId, q.classeCode, q.filiereCode);

    const lignes = await this.prisma.frais.findMany({
      where: { institutId, anneeId: annee.id, actif: true, ...this.pourClasse(classe) },
      select: { ...CHAMPS_FRAIS, tranches: { select: CHAMPS_TRANCHE } },
      orderBy: [{ categorie: { nature: 'asc' } }, { id: 'asc' }],
    });
    return {
      annee: annee.libelle,
      classe: { code: classe.code, filiereCode: classe.filiere.code },
      frais: lignes.map(({ tranches, ...base }) => presenterFrais(base, tranches)),
    };
  }

  detail(institutId: number, id: string) {
    return this.chargerPresente(institutId, id);
  }

  // =====================================================================
  //  CRÉATION
  // =====================================================================
  async creer(acteur: PayloadAcces, institutId: number, dto: CreerFraisDto, ctx: ContexteRequete) {
    const categorie = await this.prisma.categorieFrais.findFirst({ where: { code: dto.categorieCode, actif: true }, select: { id: true } });
    if (!categorie) throw new BadRequestException(`Catégorie inconnue : ${dto.categorieCode} (voir GET /frais/categories).`);

    const annee = await resoudreAnnee(this.prisma, institutId, dto.anneeId); // refuse une année clôturée
    const portee = await this.resoudrePortee(institutId, dto.classeCode, dto.filiereCode);
    const total = versCentimes(dto.montantTotal);
    const plan = normaliserPlan(total, dto.tranches ?? []);
    await this.verifierDoublon(institutId, annee.id, categorie.id, dto.libelle, portee);

    const cree = await this.prisma.$transaction(async (tx) => {
      const frais = await tx.frais.create({
        data: {
          institutId, anneeId: annee.id, categorieId: categorie.id, ...portee,
          libelle: dto.libelle, description: dto.description ?? null,
          montantTotal: total / 100, devise: dto.devise ?? 'USD', creePar: acteur.sub,
        },
        select: { id: true },
      });
      await this.ecrirePlan(tx, frais.id, plan);
      return frais;
    });

    await this.audit.enregistrer({
      action: 'FRAIS_CREE', utilisateurId: acteur.sub, institutId, entite: 'frais', entiteId: cree.id,
      details: { libelle: dto.libelle, montant: centimesVersTexte(total), devise: dto.devise ?? 'USD', tranches: plan.length }, ...ctx,
    });
    return this.chargerPresente(institutId, cree.id);
  }

  // =====================================================================
  //  MODIFICATION (libellé, description, activation, montant sous conditions)
  // =====================================================================
  async modifier(acteur: PayloadAcces, institutId: number, id: string, dto: ModifierFraisDto, ctx: ContexteRequete) {
    const f = await this.prisma.frais.findFirst({
      where: { id, institutId },
      select: {
        id: true, libelle: true, description: true, montantTotal: true, actif: true,
        categorieId: true, anneeId: true, classeId: true, filiereId: true,
        annee: { select: { estCloturee: true } }, _count: { select: { tranches: true } },
      },
    });
    if (!f) throw new NotFoundException('Frais introuvable.');
    if (f.annee.estCloturee) throw new ConflictException('Année scolaire clôturée : elle est en lecture seule.');

    const data: Prisma.FraisUpdateInput = {};
    if (dto.libelle !== undefined && dto.libelle !== f.libelle) {
      await this.verifierDoublon(institutId, f.anneeId, f.categorieId, dto.libelle, { classeId: f.classeId, filiereId: f.filiereId }, id);
      data.libelle = dto.libelle;
    }
    if (dto.description !== undefined) data.description = dto.description;
    if (dto.actif !== undefined) data.actif = dto.actif;
    if (dto.montantTotal !== undefined) {
      const nouveau = versCentimes(dto.montantTotal);
      if (nouveau !== decimalVersCentimes(f.montantTotal)) {
        if ((await this.prisma.paiement.count({ where: { fraisId: id } })) > 0) {
          throw new ConflictException('Des paiements existent déjà pour ce frais : son montant ne peut plus changer.');
        }
        if (f._count.tranches > 0) {
          throw new ConflictException(
            "Ce frais a un plan de tranches : supprimez-le d'abord (PUT /frais/:id/tranches avec une liste vide), changez le montant, puis recréez le plan.",
          );
        }
        data.montantTotal = nouveau / 100;
      }
    }
    if (Object.keys(data).length === 0) throw new BadRequestException('Aucune modification fournie.');

    await this.prisma.frais.update({ where: { id }, data });
    await this.audit.enregistrer({
      action: 'FRAIS_MODIFIE', utilisateurId: acteur.sub, institutId, entite: 'frais', entiteId: id,
      avant: { libelle: f.libelle, description: f.description, montantTotal: decimalVersTexte(f.montantTotal), actif: f.actif },
      apres: {
        libelle: dto.libelle ?? f.libelle, description: dto.description ?? f.description,
        montantTotal: dto.montantTotal !== undefined ? centimesVersTexte(versCentimes(dto.montantTotal)) : decimalVersTexte(f.montantTotal),
        actif: dto.actif ?? f.actif,
      },
      ...ctx,
    });
    return this.chargerPresente(institutId, id);
  }

  // =====================================================================
  //  PLAN DE TRANCHES : on REMPLACE tout le plan en une opération
  // =====================================================================
  async remplacerPlan(acteur: PayloadAcces, institutId: number, id: string, dto: PlanTranchesDto, ctx: ContexteRequete) {
    const f = await this.prisma.frais.findFirst({
      where: { id, institutId },
      select: { id: true, montantTotal: true, annee: { select: { estCloturee: true } } },
    });
    if (!f) throw new NotFoundException('Frais introuvable.');
    if (f.annee.estCloturee) throw new ConflictException('Année scolaire clôturée : elle est en lecture seule.');
    if ((await this.prisma.paiement.count({ where: { fraisId: id } })) > 0) {
      throw new ConflictException('Des paiements existent déjà pour ce frais : le plan de tranches ne peut plus être modifié.');
    }

    const plan = normaliserPlan(decimalVersCentimes(f.montantTotal), dto.tranches);
    await this.prisma.$transaction(async (tx) => {
      // Les sous-tranches d'abord (une tranche ne peut pas être supprimée tant qu'elle a des sous-tranches)
      await tx.tranche.deleteMany({ where: { fraisId: id, parentId: { not: null } } });
      await tx.tranche.deleteMany({ where: { fraisId: id } });
      await this.ecrirePlan(tx, id, plan);
    });

    await this.audit.enregistrer({
      action: 'FRAIS_PLAN_MODIFIE', utilisateurId: acteur.sub, institutId, entite: 'frais', entiteId: id,
      details: { tranches: plan.length }, ...ctx,
    });
    return this.chargerPresente(institutId, id);
  }

  // =====================================================================
  //  OUTILS PRIVÉS
  // =====================================================================
  private async chargerPresente(institutId: number, id: string) {
    const f = await this.prisma.frais.findFirst({
      where: { id, institutId },
      select: { ...CHAMPS_FRAIS, tranches: { select: CHAMPS_TRANCHE } },
    });
    if (!f) throw new NotFoundException('Frais introuvable.');
    const { tranches, ...base } = f;
    return presenterFrais(base, tranches);
  }

  /** L'année demandée, sinon l'année active. Une année lue peut être clôturée (lecture seule). */
  private async lireAnnee(institutId: number, anneeId?: number) {
    const annee = await this.prisma.anneeScolaire.findFirst({
      where: anneeId ? { id: anneeId, institutId } : { institutId, estActive: true },
      select: { id: true, libelle: true },
    });
    if (!annee && anneeId) throw new NotFoundException('Année scolaire introuvable.');
    return annee;
  }

  /** Un frais s'applique à une classe si : il vise cette classe, OU sa filière, OU toutes les classes. */
  private pourClasse(classe: { id: number; filiereId: number }): Prisma.FraisWhereInput {
    return { OR: [{ classeId: classe.id }, { classeId: null, filiereId: classe.filiereId }, { classeId: null, filiereId: null }] };
  }

  private async resoudrePortee(institutId: number, classeCode?: string, filiereCode?: string) {
    if (classeCode) {
      const classe = await resoudreClasse(this.prisma, institutId, classeCode, filiereCode);
      return { classeId: classe.id, filiereId: classe.filiereId };
    }
    if (filiereCode) {
      const filiere = await this.prisma.filiere.findFirst({ where: { institutId, code: filiereCode, actif: true }, select: { id: true } });
      if (!filiere) throw new NotFoundException(`Filière introuvable : ${filiereCode}`);
      return { classeId: null, filiereId: filiere.id };
    }
    return { classeId: null, filiereId: null };
  }

  private async verifierDoublon(
    institutId: number, anneeId: number, categorieId: number, libelle: string,
    portee: { classeId: number | null; filiereId: number | null }, sauf?: string,
  ): Promise<void> {
    const existant = await this.prisma.frais.findFirst({
      where: {
        institutId, anneeId, categorieId, libelle: { equals: libelle, mode: 'insensitive' },
        classeId: portee.classeId, filiereId: portee.filiereId, ...(sauf ? { NOT: { id: sauf } } : {}),
      },
      select: { id: true },
    });
    if (existant) throw new ConflictException('Ce frais existe déjà pour cette année, cette catégorie et cette portée.');
  }

  private async ecrirePlan(tx: Prisma.TransactionClient, fraisId: string, plan: TranchePlan[]): Promise<void> {
    for (const [i, t] of plan.entries()) {
      const racine = await tx.tranche.create({
        data: {
          fraisId, numero: i + 1, libelle: t.libelle, montant: t.montantCentimes / 100,
          debutLe: t.debutLe, echeanceLe: t.echeanceLe,
        },
        select: { id: true },
      });
      for (const [j, s] of t.sousTranches.entries()) {
        await tx.tranche.create({
          data: {
            fraisId, parentId: racine.id, numero: j + 1, libelle: s.libelle, montant: s.montantCentimes / 100,
            debutLe: s.debutLe, echeanceLe: s.echeanceLe,
          },
        });
      }
    }
  }
}