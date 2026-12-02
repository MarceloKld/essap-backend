import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { ContexteRequete } from '../auth/auth.types.js';
import { reponsePaginee } from '../../common/dto/pagination.dto.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { estViolationUnicite } from '../../common/utils/erreurs-prisma.js';
import type { CreerCompteDto, ListerComptesDto, ModifierCompteDto } from './dto/compte-bancaire.dto.js';

const CHAMPS_COMPTE = {
  id: true, banque: true, intitule: true, numeroCompte: true, devise: true, agence: true, swift: true,
  visibleEtudiants: true, actif: true, creeLe: true,
} satisfies Prisma.CompteBancaireSelect;

/** Les comptes sont PROPRES À CHAQUE INSTITUT : toute requête est filtrée par institutId. */
@Injectable()
export class ComptesBancairesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async lister(institutId: number, f: ListerComptesDto) {
    const filtres: Prisma.CompteBancaireWhereInput[] = [];
    if (f.devise) filtres.push({ devise: f.devise });
    if (f.actif !== undefined) filtres.push({ actif: f.actif });
    if (f.q) {
      filtres.push({ OR: [{ banque: { contains: f.q, mode: 'insensitive' } }, { intitule: { contains: f.q, mode: 'insensitive' } }] });
    }
    const where: Prisma.CompteBancaireWhereInput = { institutId, AND: filtres };
    const [total, donnees] = await this.prisma.$transaction([
      this.prisma.compteBancaire.count({ where }),
      this.prisma.compteBancaire.findMany({
        where, select: CHAMPS_COMPTE, orderBy: [{ actif: 'desc' }, { id: 'asc' }], skip: (f.page - 1) * f.limite, take: f.limite,
      }),
    ]);
    return reponsePaginee(donnees, total, f.page, f.limite);
  }

  async detail(institutId: number, id: string) {
    const compte = await this.prisma.compteBancaire.findFirst({ where: { id, institutId }, select: CHAMPS_COMPTE });
    if (!compte) throw new NotFoundException('Compte bancaire introuvable.');
    return compte;
  }

  async creer(acteur: PayloadAcces, institutId: number, dto: CreerCompteDto, ctx: ContexteRequete) {
    const institut = await this.prisma.institut.findFirst({ where: { id: institutId, supprimeLe: null }, select: { id: true } });
    if (!institut) throw new NotFoundException('Institut introuvable.');
    try {
      const compte = await this.prisma.compteBancaire.create({
        data: {
          institutId, banque: dto.banque, intitule: dto.intitule, numeroCompte: dto.numeroCompte, devise: dto.devise,
          agence: dto.agence ?? null, swift: dto.swift ?? null, visibleEtudiants: dto.visibleEtudiants ?? false, creePar: acteur.sub,
        },
        select: CHAMPS_COMPTE,
      });
      await this.audit.enregistrer({
        action: 'COMPTE_BANCAIRE_CREE', utilisateurId: acteur.sub, institutId, entite: 'comptes_bancaires', entiteId: compte.id,
        details: { banque: dto.banque, devise: dto.devise }, ...ctx,
      });
      return compte;
    } catch (erreur) {
      if (estViolationUnicite(erreur)) throw new ConflictException('Ce compte existe déjà pour cette banque.');
      throw erreur;
    }
  }

  async modifier(acteur: PayloadAcces, institutId: number, id: string, dto: ModifierCompteDto, ctx: ContexteRequete) {
    const avant = await this.detail(institutId, id);
    const data: Prisma.CompteBancaireUpdateInput = {};
    if (dto.intitule !== undefined) data.intitule = dto.intitule;
    if (dto.agence !== undefined) data.agence = dto.agence;
    if (dto.swift !== undefined) data.swift = dto.swift;
    if (dto.visibleEtudiants !== undefined) data.visibleEtudiants = dto.visibleEtudiants;
    if (dto.actif !== undefined) data.actif = dto.actif;
    if (Object.keys(data).length === 0) throw new BadRequestException('Aucune modification fournie.');

    const apres = await this.prisma.compteBancaire.update({ where: { id }, data, select: CHAMPS_COMPTE });
    await this.audit.enregistrer({
      action: 'COMPTE_BANCAIRE_MODIFIE', utilisateurId: acteur.sub, institutId, entite: 'comptes_bancaires', entiteId: id,
      avant, apres, ...ctx,
    });
    return apres;
  }
}