import { BadRequestException } from '@nestjs/common';

// Le front envoie environ 200 Ko ; le serveur tolère jusqu'à 1 Mo, puis recompresse lui-même.
export const TAILLE_MAX_PHOTO_OCTETS = 1024 * 1024;
const TYPES_AUTORISES = ['image/png', 'image/jpeg', 'image/webp'];

/**
 * Premier filtre, rapide, sur le type ANNONCÉ par le navigateur (falsifiable).
 * Le vrai contrôle, sur le contenu réel du fichier, est fait ensuite par ImageService.
 */
function filtrePhoto(
  _requete: unknown,
  fichier: { mimetype: string },
  rappel: (erreur: Error | null, accepter: boolean) => void,
): void {
  if (TYPES_AUTORISES.includes(fichier.mimetype)) rappel(null, true);
  else rappel(new BadRequestException('Format non autorisé : PNG, JPEG ou WebP uniquement.'), false);
}

/** Options communes aux envois de photo (personnel et étudiant). Au-delà de 1 Mo : erreur 413. */
export const optionsUploadPhoto = {
  limits: { fileSize: TAILLE_MAX_PHOTO_OCTETS, files: 1 },
  fileFilter: filtrePhoto,
};