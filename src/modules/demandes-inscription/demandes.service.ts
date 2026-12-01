import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { ContexteRequete } from '../auth/auth.types.js';
import { reponsePaginee } from '../../common/dto/pagination.dto.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { versTexteDate } from '../../common/utils/dates.js';
import type { InscrireEtudiantDto } from '../etudiants/dto/inscrire-etudiant.dto.js';
import { nomComplet } from '../etudiants/etudiants.commun.js';
import { InscriptionsService } from '../etudiants/inscriptions.service.js';
import type { FinaliserDemandeDto } from './dto/finaliser-demande.dto.js';
import type { ListerDemandesDto } from './dto/lister-demandes.dto.js';

/** Toutes les requêtes sont filtrées par institutId : un SGAC ne voit que les demandes de SON institut. */
@Injectable()
export class DemandesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly inscriptions: InscriptionsService,
  ) {}

  /** Pour le badge « N demandes à traiter ». */
  async resume(institutId: number) {
    const [enAttente, doublons] = await Promise.all([
      this.prisma.demandeInscription.count({ where: { institutId, statut: 'EN_ATTENTE' } }),
      this.prisma.demandeInscription.count({ where: { institutId, statut: 'EN_ATTENTE', doublonEtudiantId: { not: null } } }),
    ]);
    return { enAttente, doublonsPossibles: doublons };
  }

  async lister(institutId: number, f: ListerDemandesDto) {
    const filtres: Prisma.DemandeInscriptionWhereInput[] = [];
    if (f.statut) filtres.push({ statut: f.statut });
    if (f.q) {
      filtres.push({
        OR: [
          { nom: { contains: f.q, mode: 'insensitive' } },
          { postnom: { contains: f.q, mode: 'insensitive' } },
          { prenom: { contains: f.q, mode: 'insensitive' } },
          { reference: { contains: f.q.toUpperCase() } },
          { telephone: { contains: f.q } },
        ],
      });
    }
    const where: Prisma.DemandeInscriptionWhereInput = { institutId, AND: filtres };

    const [total, lignes] = await this.prisma.$transaction([
      this.prisma.demandeInscription.count({ where }),
      this.prisma.demandeInscription.findMany({
        where,
        orderBy: { creeLe: 'asc' }, // les plus anciennes d'abord : premier arrivé, premier servi
        skip: (f.page - 1) * f.limite,
        take: f.limite,
        select: {
          id: true, reference: true, statut: true, typeDemande: true, nom: true, postnom: true, prenom: true, sexe: true,
          telephone: true, creeLe: true, doublonEtudiantId: true,
          classe: { select: { code: true, filiere: { select: { code: true, libelle: true } } } },
        },
      }),
    ]);

    const donnees = lignes.map(({ doublonEtudiantId, classe, ...d }) => ({
      ...d,
      nomComplet: nomComplet(d),
      classeCode: classe.code,
      filiereCode: classe.filiere.code,
      filiereLibelle: classe.filiere.libelle,
      doublonPossible: doublonEtudiantId !== null,
    }));
    return reponsePaginee(donnees, total, f.page, f.limite);
  }

  async detail(institutId: number, id: string) {
    const d = await this.prisma.demandeInscription.findFirst({
      where: { id, institutId },
      include: {
        classe: { select: { code: true, libelle: true, filiere: { select: { code: true, libelle: true } } } },
        annee: { select: { libelle: true } },
        etudiant: { select: { id: true, matricule: true } },
      },
    });
    if (!d) throw new NotFoundException('Demande introuvable.');

    const { classe, annee, etudiant, doublonEtudiantId, dateNaissance, ...reste } = d;
    // L'étudiant déjà connu (s'il y en a un) : le SGAC voit son matricule pour décider
    const correspondant = doublonEtudiantId
      ? await this.prisma.etudiant.findFirst({
          where: { id: doublonEtudiantId, institutId, supprimeLe: null },
          select: { id: true, matricule: true, nom: true, postnom: true, prenom: true, statut: true },
        })
      : null;

    return {
      ...reste,
      dateNaissance: versTexteDate(dateNaissance),
      nomComplet: nomComplet(d),
      classeCode: classe.code,
      classeLibelle: classe.libelle,
      filiereCode: classe.filiere.code,
      filiereLibelle: classe.filiere.libelle,
      anneeLibelle: annee.libelle,
      doublonPossible: doublonEtudiantId !== null,
      etudiantCorrespondant: correspondant ? { ...correspondant, nomComplet: nomComplet(correspondant) } : null,
      etudiantCree: etudiant,
    };
  }

  // =====================================================================
  //  FINALISER : le candidat s'est présenté, les pièces sont vérifiées
  // =====================================================================
  async finaliser(acteur: PayloadAcces, institutId: number, id: string, dto: FinaliserDemandeDto, ctx: ContexteRequete) {
    const demande = await this.prisma.demandeInscription.findFirst({
      where: { id, institutId },
      include: { classe: { select: { code: true, filiere: { select: { code: true } } } } },
    });
    if (!demande) throw new NotFoundException('Demande introuvable.');
    if (demande.statut !== 'EN_ATTENTE') throw new ConflictException('Cette demande est déjà traitée.');

    const reinscription = demande.typeDemande === 'REINSCRIPTION';
    if (reinscription && (!dto.etudiantId || !dto.decision)) {
      throw new BadRequestException("Réinscription : indiquez l'étudiant (etudiantId) et la décision (PASSAGE, REDOUBLEMENT ou REPRISE).");
    }

    // On « réserve » la demande AVANT de créer l'étudiant : si deux personnes cliquent en même temps, une seule passe.
    const reserve = await this.prisma.demandeInscription.updateMany({
      where: { id, institutId, statut: 'EN_ATTENTE' },
      data: { statut: 'FINALISEE', traiteePar: acteur.sub, traiteeLe: new Date() },
    });
    if (reserve.count !== 1) throw new ConflictException('Cette demande est déjà traitée.');

    try {
      const resultat = reinscription
        ? await this.inscriptions.reinscrire(
            acteur, institutId, dto.etudiantId as string,
            {
              decision: dto.decision as 'PASSAGE' | 'REDOUBLEMENT' | 'REPRISE',
              classeCode: dto.classeCode, filiereCode: dto.filiereCode, anneeId: dto.anneeId,
              piecesFournies: dto.piecesFournies, faitA: dto.faitA,
            },
            ctx,
          )
        : await this.inscriptions.inscrire(acteur, institutId, this.versInscription(demande, dto), ctx);

      await this.prisma.demandeInscription.update({ where: { id }, data: { etudiantId: resultat.etudiant.id } });
      await this.audit.enregistrer({
        action: 'DEMANDE_INSCRIPTION_FINALISEE', utilisateurId: acteur.sub, institutId, entite: 'demandes_inscription', entiteId: id,
        details: { reference: demande.reference, matricule: resultat.etudiant.matricule }, ...ctx,
      });
      return { demande: { reference: demande.reference, statut: 'FINALISEE' as const }, ...resultat };
    } catch (erreur) {
      // L'inscription a échoué (doublon, année clôturée...) : la demande redevient « en attente ».
      await this.prisma.demandeInscription.updateMany({
        where: { id, institutId },
        data: { statut: 'EN_ATTENTE', traiteePar: null, traiteeLe: null },
      });
      throw erreur;
    }
  }

  async refuser(acteur: PayloadAcces, institutId: number, id: string, motif: string, ctx: ContexteRequete) {
    const demande = await this.prisma.demandeInscription.findFirst({ where: { id, institutId }, select: { id: true, statut: true, reference: true } });
    if (!demande) throw new NotFoundException('Demande introuvable.');
    if (demande.statut !== 'EN_ATTENTE') throw new ConflictException('Cette demande est déjà traitée.');

    const maj = await this.prisma.demandeInscription.updateMany({
      where: { id, institutId, statut: 'EN_ATTENTE' },
      data: { statut: 'REFUSEE', motifRefus: motif, traiteePar: acteur.sub, traiteeLe: new Date() },
    });
    if (maj.count !== 1) throw new ConflictException('Cette demande est déjà traitée.');

    await this.audit.enregistrer({
      action: 'DEMANDE_INSCRIPTION_REFUSEE', utilisateurId: acteur.sub, institutId, entite: 'demandes_inscription', entiteId: id,
      details: { reference: demande.reference, motif }, ...ctx,
    });
    return { reference: demande.reference, statut: 'REFUSEE' as const };
  }

  /** Les informations du candidat, avec les corrections éventuelles du SGAC, au format d'une inscription. */
  private versInscription(
    d: Prisma.DemandeInscriptionGetPayload<{ include: { classe: { select: { code: true; filiere: { select: { code: true } } } } } }>,
    dto: FinaliserDemandeDto,
  ): InscrireEtudiantDto {
    const base = {
      nom: d.nom, postnom: d.postnom ?? undefined, prenom: d.prenom ?? undefined, sexe: d.sexe,
      dateNaissance: versTexteDate(d.dateNaissance),
      lieuNaissance: d.lieuNaissance ?? undefined, nationalite: d.nationalite ?? undefined, etatCivil: d.etatCivil ?? undefined,
      telephone: d.telephone, email: d.email ?? undefined, adresse: d.adresse ?? undefined,
      contactUrgenceNom: d.contactUrgenceNom ?? undefined, contactUrgenceTelephone: d.contactUrgenceTelephone ?? undefined,
      dernierDiplome: d.dernierDiplome ?? undefined, anneeObtention: d.anneeObtention ?? undefined,
      etablissementOrigine: d.etablissementOrigine ?? undefined, villePaysOrigine: d.villePaysOrigine ?? undefined,
    };
    // Les corrections du SGAC remplacent les valeurs du candidat (les champs non renseignés sont ignorés).
    const corrections = Object.fromEntries(Object.entries(dto.corrections ?? {}).filter(([, valeur]) => valeur !== undefined));
    return {
      ...base,
      ...corrections,
      classeCode: dto.classeCode ?? d.classe.code,
      filiereCode: dto.filiereCode ?? d.classe.filiere.code,
      anneeId: dto.anneeId,
      piecesFournies: dto.piecesFournies,
      faitA: dto.faitA,
      ignorerDoublon: dto.ignorerDoublon,
    } as InscrireEtudiantDto;
  }
}