import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { ContexteRequete } from '../auth/auth.types.js';
import { reponsePaginee } from '../../common/dto/pagination.dto.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { estViolationUnicite } from '../../common/utils/erreurs-prisma.js';
import { resoudreClasse } from '../etudiants/etudiants.commun.js';
import { assemblerAffichageFige, assemblerListeFigee, type FiltresFiges } from './assemblage-fige.js';
import type { AffichageInstantaneDto, CreerInstantaneDto, FiltresInstantaneDto, ListerInstantanesDto } from './dto/instantane.dto.js';
import type { ListeJuryDto } from './dto/jury.dto.js';
import { JuryExportService, type FichierExporte, type FormatExport } from './jury-export.service.js';
import { JuryService } from './jury.service.js';
import type { AffichageJury, ListeJury } from './types-jury.js';

const LIMITE_ETUDIANTS = 5000;
const texteJour = (d: Date): string => d.toISOString().slice(0, 10);

const CHAMPS_RESUME = {
  id: true, libelle: true, dateReference: true, figeLe: true, effectif: true, enOrdre: true, tauxPaiement: true,
  annee: { select: { id: true, libelle: true } },
  classe: { select: { code: true, libelle: true } },
  auteur: { select: { nomUtilisateur: true, nom: true, postnom: true, prenom: true } },
} satisfies Prisma.InstantaneJurySelect;
type Resume = Prisma.InstantaneJuryGetPayload<{ select: typeof CHAMPS_RESUME }>;

const nomAuteur = (r: Resume): string | null =>
  r.auteur ? [r.auteur.nom, r.auteur.postnom, r.auteur.prenom].filter(Boolean).join(' ') || r.auteur.nomUtilisateur : null;

function presenter(r: Resume) {
  return {
    id: r.id,
    libelle: r.libelle,
    annee: r.annee,
    classe: { code: r.classe.code, libelle: r.classe.libelle },
    dateReference: r.dateReference ? texteJour(r.dateReference) : null,
    figeLe: r.figeLe.toISOString(),
    figePar: r.auteur ? { nomUtilisateur: r.auteur.nomUtilisateur, nom: nomAuteur(r) } : null,
    effectif: r.effectif,
    enOrdre: r.enOrdre,
    tauxPaiement: Number(r.tauxPaiement.toFixed(1)),
  };
}

/**
 * LES INSTANTANÉS FIGÉS : on enregistre la liste COMPLÈTE d'une classe, telle que le serveur la calcule à ce moment-là, une fois
 * pour toutes (un déclencheur de la base interdit de la modifier ou de la supprimer). Ensuite on la relit et on l'exporte à
 * l'identique : seuls les filtres demandés sont appliqués, sur les données figées et avec les seuils figés.
 */
@Injectable()
export class InstantanesJuryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly jury: JuryService,
    private readonly exports: JuryExportService,
  ) {}

  // =====================================================================
  //  FIGER
  // =====================================================================
  async creer(acteur: PayloadAcces, institutId: number, dto: CreerInstantaneDto, ctx: ContexteRequete) {
    // La liste COMPLÈTE de la classe : aucun filtre (ils s'appliqueront à la relecture)
    const liste = await this.jury.listeComplete(institutId, {
      anneeId: dto.anneeId, classeCode: dto.classeCode, filiereCode: dto.filiereCode, dateReference: dto.dateReference, page: 1, limite: 100,
    } as ListeJuryDto);
    if (liste.donnees.length === 0) throw new ConflictException("Cette classe n'a aucun étudiant pour cette année : il n'y a rien à figer.");
    if (liste.donnees.length > LIMITE_ETUDIANTS) throw new BadRequestException(`Classe trop grande (plus de ${LIMITE_ETUDIANTS} étudiants).`);
    const classe = await resoudreClasse(this.prisma, institutId, dto.classeCode, dto.filiereCode);

    try {
      const cree = await this.prisma.instantaneJury.create({
        data: {
          institutId, anneeId: liste.anneeScolaire.id, classeId: classe.id, libelle: dto.libelle,
          dateReference: liste.dateReference ? new Date(`${liste.dateReference}T00:00:00Z`) : null,
          figePar: acteur.sub, effectif: liste.donnees.length, enOrdre: liste.statistiques.enOrdre.nombre,
          tauxPaiement: liste.statistiques.financier.pourcentage,
          donnees: liste as unknown as Prisma.InputJsonValue,
        },
        select: CHAMPS_RESUME,
      });
      await this.audit.enregistrer({
        action: 'JURY_INSTANTANE_CREE', utilisateurId: acteur.sub, institutId, entite: 'instantanes_jury', entiteId: cree.id,
        details: {
          libelle: dto.libelle, annee: liste.anneeScolaire.libelle, classe: liste.classe.code, dateReference: liste.dateReference,
          effectif: liste.donnees.length, enOrdre: liste.statistiques.enOrdre.nombre,
        },
        ...ctx,
      });
      return presenter(cree);
    } catch (erreur) {
      if (estViolationUnicite(erreur)) throw new ConflictException('Un instantané porte déjà ce nom pour cette classe et cette année : choisissez un autre nom.');
      throw erreur;
    }
  }

  // =====================================================================
  //  LIRE
  // =====================================================================
  async lister(institutId: number, f: ListerInstantanesDto) {
    const filtres: Prisma.InstantaneJuryWhereInput[] = [];
    if (f.anneeId) filtres.push({ anneeId: f.anneeId });
    if (f.classeCode) filtres.push({ classe: { code: f.classeCode } });
    if (f.q) filtres.push({ libelle: { contains: f.q, mode: 'insensitive' } });
    const where: Prisma.InstantaneJuryWhereInput = { institutId, AND: filtres };
    const [total, lignes] = await Promise.all([
      this.prisma.instantaneJury.count({ where }),
      this.prisma.instantaneJury.findMany({ where, select: CHAMPS_RESUME, orderBy: { figeLe: 'desc' }, skip: (f.page - 1) * f.limite, take: f.limite }),
    ]);
    return reponsePaginee(lignes.map(presenter), total, f.page, f.limite);
  }

  /** La liste figée, avec les filtres demandés, paginée comme la liste en direct. */
  async detail(institutId: number, id: string, q: FiltresInstantaneDto) {
    const { row, base } = await this.figee(institutId, id);
    const { donnees, ...reste } = this.listeDe(row, base, this.filtres(q));
    return { ...reste, ...reponsePaginee(donnees.slice((q.page - 1) * q.limite, q.page * q.limite), donnees.length, q.page, q.limite) };
  }

  /** « En ordre / non en ordre » de l'instantané, sans aucun montant. */
  async affichage(institutId: number, id: string, q: AffichageInstantaneDto): Promise<AffichageJury> {
    const { row, base } = await this.figee(institutId, id);
    const a = assemblerAffichageFige(base, q.sexe);
    return { ...a, titre: `${a.titre} (instantané « ${row.libelle} »)` };
  }

  // =====================================================================
  //  EXPORTER
  // =====================================================================
  async exporter(acteur: PayloadAcces, institutId: number, id: string, q: FiltresInstantaneDto, format: FormatExport, ctx: ContexteRequete): Promise<FichierExporte> {
    const { row, base } = await this.figee(institutId, id);
    return this.exports.listeFigee(acteur, institutId, this.listeDe(row, base, this.filtres(q)), format, { id: row.id, libelle: row.libelle }, ctx);
  }

  async exporterAffichage(acteur: PayloadAcces, institutId: number, id: string, q: AffichageInstantaneDto, ctx: ContexteRequete): Promise<FichierExporte> {
    const { row } = await this.figee(institutId, id);
    return this.exports.affichageFige(acteur, institutId, await this.affichage(institutId, id, q), q.sexe ?? null, { id: row.id, libelle: row.libelle }, ctx);
  }

  // =====================================================================
  //  OUTILS PRIVÉS
  // =====================================================================
  private async figee(institutId: number, id: string): Promise<{ row: Resume; base: ListeJury }> {
    const ligne = await this.prisma.instantaneJury.findFirst({ where: { id, institutId }, select: { ...CHAMPS_RESUME, donnees: true } });
    if (!ligne) throw new NotFoundException('Instantané introuvable.');
    const { donnees, ...row } = ligne;
    return { row, base: donnees as unknown as ListeJury };
  }

  private listeDe(row: Resume, base: ListeJury, f: FiltresFiges): ListeJury {
    return {
      ...assemblerListeFigee(base, f),
      instantane: { id: row.id, libelle: row.libelle, figeLe: row.figeLe.toISOString(), figePar: nomAuteur(row) },
    };
  }

  private filtres(q: FiltresInstantaneDto): FiltresFiges {
    return {
      statut: q.statut, pourcentageMin: q.pourcentageMin, pourcentageMax: q.pourcentageMax, sexe: q.sexe,
      detteAncienne: q.detteAncienne, q: q.q, tri: q.tri,
    };
  }
}