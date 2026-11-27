import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { ContexteRequete } from '../auth/auth.types.js';
import type { FichierEnvoye } from '../../common/types/fichier-envoye.js';
import { CloudinaryService } from '../medias/cloudinary.service.js';
import { ImageService } from '../medias/image.service.js';
import { urlPhotoSignee } from '../medias/urls-medias.js';

/**
 * Photo de profil d'un étudiant. Utilisé par le personnel (SGAC, DG) ET par l'étudiant lui-même.
 * L'institut vient TOUJOURS du jeton ou de la vérification d'accès, jamais d'une valeur envoyée par le navigateur.
 */
@Injectable()
export class PhotoEtudiantService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly images: ImageService,
    private readonly cloudinary: CloudinaryService,
  ) {}

  /** auteurId = identifiant de l'utilisateur du personnel, ou null si c'est l'étudiant lui-même. */
  async definir(
    auteurId: string | null,
    institutId: number,
    etudiantId: string,
    fichier: FichierEnvoye | undefined,
    ctx: ContexteRequete,
  ) {
    // L'étudiant doit exister DANS cet institut (sinon 404, même pour un étudiant d'un autre institut)
    const etudiant = await this.prisma.etudiant.findFirst({
      where: { id: etudiantId, institutId, supprimeLe: null },
      select: { id: true, photoCle: true },
    });
    if (!etudiant) throw new NotFoundException('Étudiant introuvable.');
    if (!fichier) throw new BadRequestException('Aucun fichier reçu : envoyez une image dans le champ « fichier ».');

    // 1) vraie image, carré 480 x 480, WebP ; 2) envoi sur Cloudinary ; 3) enregistrement ; 4) ancienne photo supprimée
    const photo = await this.images.preparerPhoto(fichier.buffer);
    const { idPublic } = await this.cloudinary.televerserPhoto(institutId, etudiantId, photo.tampon);
    await this.prisma.etudiant.update({ where: { id: etudiantId }, data: { photoCle: idPublic, photoMajLe: new Date() } });
    if (etudiant.photoCle) await this.cloudinary.supprimerPhoto(etudiant.photoCle);

    await this.audit.enregistrer({
      action: 'ETUDIANT_PHOTO_MODIFIEE', utilisateurId: auteurId, institutId, entite: 'etudiants', entiteId: etudiantId,
      details: { octetsOriginal: fichier.size, octetsFinal: photo.octets }, ...ctx,
    });
    return {
      aPhoto: true,
      photoUrl: urlPhotoSignee(idPublic, 'normale'),
      photoMiniatureUrl: urlPhotoSignee(idPublic, 'miniature'),
      original: { octets: fichier.size },
      final: { octets: photo.octets, largeur: photo.largeur, hauteur: photo.hauteur, format: 'webp' },
    };
  }

  async supprimer(auteurId: string | null, institutId: number, etudiantId: string, ctx: ContexteRequete) {
    const etudiant = await this.prisma.etudiant.findFirst({
      where: { id: etudiantId, institutId, supprimeLe: null },
      select: { id: true, photoCle: true },
    });
    if (!etudiant) throw new NotFoundException('Étudiant introuvable.');

    if (etudiant.photoCle) {
      await this.cloudinary.supprimerPhoto(etudiant.photoCle);
      await this.prisma.etudiant.update({ where: { id: etudiantId }, data: { photoCle: null, photoMajLe: null } });
    }
    await this.audit.enregistrer({
      action: 'ETUDIANT_PHOTO_SUPPRIMEE', utilisateurId: auteurId, institutId, entite: 'etudiants', entiteId: etudiantId, ...ctx,
    });
    return { aPhoto: false, photoUrl: null, photoMiniatureUrl: null };
  }
}