import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { ContexteRequete } from '../auth/auth.types.js';
import { CHAMPS_ETUDIANT, presenterEtudiant } from '../etudiants/etudiants.commun.js';
import { PhotoEtudiantService } from '../etudiants/photo-etudiant.service.js';
import type { FichierEnvoye } from '../../common/types/fichier-envoye.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import type { ConfirmerProfilDto } from './dto/confirmer-profil.dto.js';

/**
 * Tout ce que l'ÉTUDIANT fait sur SON propre profil. L'identité vient du jeton :
 * un étudiant ne peut agir que sur lui-même, jamais sur quelqu'un d'autre.
 */
@Injectable()
export class EspaceEtudiantService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly photos: PhotoEtudiantService,
  ) {}

  /** Son profil complet, avec les indicateurs qui pilotent l'écran de première connexion. */
  async profil(u: PayloadAcces) {
    const { etudiantId, institutId } = this.exiger(u);
    const e = await this.prisma.etudiant.findFirst({
      where: { id: etudiantId, institutId, supprimeLe: null },
      select: {
        ...CHAMPS_ETUDIANT,
        institut: { select: { nom: true, sigle: true } },
        inscriptions: {
          where: { annuleeLe: null },
          orderBy: { annee: { dateDebut: 'desc' } },
          take: 1,
          select: {
            type: true,
            classe: { select: { code: true, libelle: true, filiere: { select: { libelle: true } } } },
            annee: { select: { libelle: true } },
          },
        },
      },
    });
    if (!e) throw new NotFoundException('Profil introuvable.');

    const { institut, inscriptions, ...base } = e;
    const derniere = inscriptions[0];
    return {
      ...presenterEtudiant(base),
      institut,
      inscriptionCourante: derniere
        ? {
            type: derniere.type,
            classeCode: derniere.classe.code,
            classeLibelle: derniere.classe.libelle,
            filiereLibelle: derniere.classe.filiere.libelle,
            anneeLibelle: derniere.annee.libelle,
          }
        : null,
      onboarding: this.onboarding(base.photoCle, base.profilVerifieLe),
    };
  }

  async definirPhoto(u: PayloadAcces, fichier: FichierEnvoye | undefined, ctx: ContexteRequete) {
    const { etudiantId, institutId } = this.exiger(u);
    const resultat = await this.photos.definir(null, institutId, etudiantId, fichier, ctx);
    return { ...resultat, onboarding: await this.etatOnboarding(etudiantId) };
  }

  async supprimerPhoto(u: PayloadAcces, ctx: ContexteRequete) {
    const { etudiantId, institutId } = this.exiger(u);
    const resultat = await this.photos.supprimer(null, institutId, etudiantId, ctx);
    return { ...resultat, onboarding: await this.etatOnboarding(etudiantId) };
  }

  /**
   * « Mes informations sont correctes » (conforme = true) ou « il y a une erreur » (conforme = false + remarque).
   * Dans les deux cas l'étudiant a VÉRIFIÉ son profil : l'écran de première connexion ne se répète pas.
   * Une remarque est visible par le SGAC dans la fiche de l'étudiant.
   */
  async confirmer(u: PayloadAcces, dto: ConfirmerProfilDto, ctx: ContexteRequete) {
    const { etudiantId, institutId } = this.exiger(u);
    if (!dto.conforme && !dto.remarque) throw new BadRequestException('Décrivez ce qui est incorrect (champ « remarque »).');

    const maj = await this.prisma.etudiant.updateMany({
      where: { id: etudiantId, institutId, supprimeLe: null },
      data: { profilVerifieLe: new Date(), profilRemarque: dto.conforme ? null : (dto.remarque ?? null) },
    });
    if (maj.count !== 1) throw new NotFoundException('Profil introuvable.');

    await this.audit.enregistrer({
      action: 'PROFIL_ETUDIANT_VERIFIE', institutId, entite: 'etudiants', entiteId: etudiantId,
      details: { conforme: dto.conforme }, ...ctx,
    });
    return { onboarding: await this.etatOnboarding(etudiantId) };
  }

  // ------------------------------------------------------------------ outils privés
  private exiger(u: PayloadAcces): { etudiantId: string; institutId: number } {
    if (u.type !== 'ETUDIANT' || u.institutId === null) throw new ForbiddenException('Réservé aux étudiants.');
    return { etudiantId: u.sub, institutId: u.institutId };
  }

  private onboarding(photoCle: string | null, profilVerifieLe: Date | null) {
    return { photoManquante: photoCle === null, profilAVerifier: profilVerifieLe === null };
  }

  private async etatOnboarding(etudiantId: string) {
    const e = await this.prisma.etudiant.findUnique({ where: { id: etudiantId }, select: { photoCle: true, profilVerifieLe: true } });
    return this.onboarding(e?.photoCle ?? null, e?.profilVerifieLe ?? null);
  }
}