import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';

/**
 * LA LISTE PUBLIQUE DES INSTITUTS : de quoi laisser un visiteur du site choisir son établissement.
 * On n'expose que ce qu'un établissement affiche déjà publiquement. Jamais d'identifiant interne : un institut se désigne par son CODE.
 */
@Injectable()
export class PublicInstitutsService {
  constructor(private readonly prisma: PrismaService) {}

  async lister() {
    const lignes = await this.prisma.institut.findMany({
      // Actif, non supprimé, et avec une année scolaire active : sans elle, aucune inscription n'est possible
      where: { actif: true, supprimeLe: null, anneesScolaires: { some: { estActive: true, estCloturee: false } } },
      select: { code: true, nom: true, sigle: true, logoUrl: true, adresse: true, telephone: true, telephone2: true, estPrincipal: true },
      orderBy: [{ estPrincipal: 'desc' }, { nom: 'asc' }],
    });
    const instituts = lignes.map((i) => ({
      code: i.code, nom: i.nom, sigle: i.sigle, logoUrl: i.logoUrl, adresse: i.adresse, telephone: i.telephone, telephone2: i.telephone2, parDefaut: i.estPrincipal,
    }));
    return { instituts, codeParDefaut: instituts.find((i) => i.parDefaut)?.code ?? null };
  }
}