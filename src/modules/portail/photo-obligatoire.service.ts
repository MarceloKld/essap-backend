import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';

/**
 * LA PHOTO DE PROFIL EST OBLIGATOIRE dès la première connexion : sans elle, ni finances ni reçus dans l'espace connecté.
 * Le code « PHOTO_REQUISE » permet au front d'afficher l'écran d'envoi de la photo (PUT /etudiant/profil/photo).
 */
@Injectable()
export class PhotoObligatoireService {
  constructor(private readonly prisma: PrismaService) {}

  async exiger(etudiantId: string): Promise<void> {
    const e = await this.prisma.etudiant.findUnique({ where: { id: etudiantId }, select: { photoCle: true } });
    if (!e || e.photoCle === null) {
      throw new ForbiddenException({
        statusCode: 403, error: 'Forbidden', code: 'PHOTO_REQUISE',
        message: 'Ajoutez votre photo de profil pour accéder à votre espace.',
      });
    }
  }
}