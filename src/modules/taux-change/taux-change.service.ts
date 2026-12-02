import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { ContexteRequete } from '../auth/auth.types.js';
import { PaginationDto, reponsePaginee } from '../../common/dto/pagination.dto.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { centimesVersTexte, convertirCentimes, versCentimes } from '../../common/utils/argent.js';
import type { ConvertirDto, CreerTauxDto } from './dto/taux-change.dto.js';

const CHAMPS_TAUX = { id: true, taux: true, valideDepuis: true } satisfies Prisma.TauxChangeSelect;
type TauxLu = Prisma.TauxChangeGetPayload<{ select: typeof CHAMPS_TAUX }>;

const JOURS_FUTUR_MAX = 7;
const ECART_MAX = 1.5; // au-delà de +50 % ou en dessous de -33 % : confirmation exigée

/** Un seul sens est enregistré : « 1 USD = taux FC ». Le sens inverse se calcule. */
const PAIRE = { deviseSource: 'USD', deviseCible: 'FC' } as const;

function presenter(t: TauxLu) {
  const taux = t.taux.toFixed(6);
  return {
    id: t.id,
    deviseSource: 'USD' as const,
    deviseCible: 'FC' as const,
    taux,
    unFcEnUsd: (1 / Number(taux)).toFixed(8),
    valideDepuis: t.valideDepuis.toISOString(),
  };
}

/** Les taux sont PROPRES À CHAQUE INSTITUT et ne sont jamais modifiés : on en ajoute un nouveau (historique). */
@Injectable()
export class TauxChangeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Le taux valable à une date donnée = le plus récent dont le début est avant cette date. Sert aussi aux paiements (B6c). */
  tauxA(institutId: number, le: Date): Promise<TauxLu | null> {
    return this.prisma.tauxChange.findFirst({
      where: { institutId, ...PAIRE, valideDepuis: { lte: le } },
      orderBy: { valideDepuis: 'desc' },
      select: CHAMPS_TAUX,
    });
  }

  async courant(institutId: number) {
    const t = await this.tauxA(institutId, new Date());
    if (!t) throw new NotFoundException("Aucun taux de change n'est encore défini pour cet institut.");
    return presenter(t);
  }

  async historique(institutId: number, p: PaginationDto) {
    const where: Prisma.TauxChangeWhereInput = { institutId, ...PAIRE };
    const [total, lignes] = await this.prisma.$transaction([
      this.prisma.tauxChange.count({ where }),
      this.prisma.tauxChange.findMany({
        where,
        select: { ...CHAMPS_TAUX, creeLe: true },
        orderBy: { valideDepuis: 'desc' },
        skip: (p.page - 1) * p.limite,
        take: p.limite,
      }),
    ]);
    return reponsePaginee(lignes.map((l) => ({ ...presenter(l), enregistreLe: l.creeLe.toISOString() })), total, p.page, p.limite);
  }

  async creer(acteur: PayloadAcces, institutId: number, dto: CreerTauxDto, ctx: ContexteRequete) {
    const debut = dto.valideDepuis ? new Date(dto.valideDepuis) : new Date();
    if (Number.isNaN(debut.getTime())) throw new BadRequestException('Date de début invalide.');
    if (debut.getTime() > Date.now() + JOURS_FUTUR_MAX * 86_400_000) {
      throw new BadRequestException(`Le début de validité ne peut pas dépasser ${JOURS_FUTUR_MAX} jours dans le futur.`);
    }

    const dernier = await this.prisma.tauxChange.findFirst({
      where: { institutId, ...PAIRE },
      orderBy: { valideDepuis: 'desc' },
      select: CHAMPS_TAUX,
    });
    if (dernier) {
      if (debut <= dernier.valideDepuis) {
        throw new ConflictException(
          `Le début de validité doit être postérieur à celui du dernier taux (${dernier.valideDepuis.toISOString()}). Un taux enregistré ne se modifie pas : ajoutez-en un nouveau.`,
        );
      }
      // Garde-fou contre la faute de frappe : 28500 au lieu de 2850
      const ancien = Number(dernier.taux.toFixed(6));
      const rapport = dto.taux / ancien;
      if (!dto.confirmer && (rapport > ECART_MAX || rapport < 1 / ECART_MAX)) {
        throw new ConflictException(
          `Ce taux (${dto.taux}) s'écarte de plus de 50 % du taux actuel (${ancien}). Vérifiez-le, puis renvoyez avec "confirmer": true.`,
        );
      }
    }

    const cree = await this.prisma.tauxChange.create({
      data: { institutId, ...PAIRE, taux: dto.taux, valideDepuis: debut, creePar: acteur.sub },
      select: CHAMPS_TAUX,
    });
    await this.audit.enregistrer({
      action: 'TAUX_CHANGE_CREE', utilisateurId: acteur.sub, institutId, entite: 'taux_change', entiteId: String(cree.id),
      details: { taux: dto.taux, valideDepuis: debut.toISOString(), ancienTaux: dernier ? dernier.taux.toFixed(6) : null }, ...ctx,
    });
    return presenter(cree);
  }

  async convertir(institutId: number, q: ConvertirDto) {
    const centimes = versCentimes(q.montant);
    if (q.de === q.vers) {
      return { montant: centimesVersTexte(centimes), de: q.de, vers: q.vers, taux: null, tauxValideDepuis: null, resultat: centimesVersTexte(centimes) };
    }
    const le = q.le ? new Date(q.le) : new Date();
    if (Number.isNaN(le.getTime())) throw new BadRequestException('Date invalide.');
    const t = await this.tauxA(institutId, le);
    if (!t) throw new NotFoundException('Aucun taux de change défini pour cette date.');

    return {
      montant: centimesVersTexte(centimes),
      de: q.de,
      vers: q.vers,
      taux: t.taux.toFixed(6),
      tauxValideDepuis: t.valideDepuis.toISOString(),
      resultat: centimesVersTexte(convertirCentimes(centimes, q.de, q.vers, Number(t.taux.toFixed(6)))),
    };
  }
}