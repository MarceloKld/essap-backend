import { BadRequestException, Injectable } from '@nestjs/common';
import sharp from 'sharp';
import { retirerFondUni } from '../../common/utils/fond-image.js';

const FORMATS_AUTORISES = ['jpeg', 'png', 'webp'];
const LIMITE_PIXELS = 25_000_000; // contre les « bombes d'images » : fichier léger mais image gigantesque
const COTE_MAX_LOGO = 512;
const COTE_MIN_LOGO = 64;
const COTE_PHOTO = 480; // photo de profil : carré de 480 x 480
const COTE_MIN_PHOTO = 200;
const POIDS_MAX_PHOTO = 200_000; // environ 200 Ko
const QUALITES_PHOTO = [82, 72, 62, 50, 40]; // on baisse la qualité jusqu'à passer sous 200 Ko

export interface ImagePreparee {
  tampon: Buffer;
  largeur: number;
  hauteur: number;
  octets: number;
}
export type LogoPrepare = ImagePreparee;

/**
 * Prépare une image avant envoi : on vérifie qu'elle est VRAIE, on la réduit, on la convertit en WebP.
 * La librairie « sharp » décode réellement le fichier : l'extension et le type annoncés par
 * le navigateur ne comptent pas (ils sont faciles à falsifier).
 */
@Injectable()
export class ImageService {
  /** Logo : tient dans 512 x 512, jamais agrandi. Le fond uni d'un JPEG est rendu transparent. */
  async preparerLogo(source: Buffer): Promise<ImagePreparee> {
    await this.verifier(source, COTE_MIN_LOGO);
    try {
      const reduit = await sharp(source, { limitInputPixels: LIMITE_PIXELS })
        .rotate() // corrige l'orientation (photos de téléphone)
        .resize({ width: COTE_MAX_LOGO, height: COTE_MAX_LOGO, fit: 'inside', withoutEnlargement: true })
        .png()
        .toBuffer();
      const sansFond = await retirerFondUni(reduit);
      const { data, info } = await sharp(sansFond)
        .webp({ quality: 85, alphaQuality: 100 })
        .toBuffer({ resolveWithObject: true });
      return { tampon: data, largeur: info.width, hauteur: info.height, octets: info.size };
    } catch {
      throw new BadRequestException("Impossible de traiter l'image.");
    }
  }

  /** Photo de profil : carré de 480 x 480 recadré sur le sujet, WebP d'environ 200 Ko maximum. */
  async preparerPhoto(source: Buffer): Promise<ImagePreparee> {
    await this.verifier(source, COTE_MIN_PHOTO);
    try {
      for (const qualite of QUALITES_PHOTO) {
        const { data, info } = await sharp(source, { limitInputPixels: LIMITE_PIXELS })
          .rotate()
          .resize({ width: COTE_PHOTO, height: COTE_PHOTO, fit: 'cover', position: sharp.strategy.attention })
          .webp({ quality: qualite })
          .toBuffer({ resolveWithObject: true });
        const derniere = qualite === QUALITES_PHOTO[QUALITES_PHOTO.length - 1];
        if (data.length <= POIDS_MAX_PHOTO || derniere) {
          return { tampon: data, largeur: info.width, hauteur: info.height, octets: info.size };
        }
      }
    } catch {
      throw new BadRequestException("Impossible de traiter l'image.");
    }
    throw new BadRequestException("Impossible de traiter l'image.");
  }

  /** Est-ce vraiment une image lisible, d'un format autorisé et assez grande ? */
  private async verifier(source: Buffer, coteMin: number): Promise<void> {
    const meta = await this.lireMetadonnees(source);
    if (!meta) throw new BadRequestException("Fichier invalide : ce n'est pas une image lisible.");
    if (!meta.format || !FORMATS_AUTORISES.includes(meta.format)) {
      throw new BadRequestException('Format non autorisé : PNG, JPEG ou WebP uniquement.');
    }
    if ((meta.width ?? 0) < coteMin || (meta.height ?? 0) < coteMin) {
      throw new BadRequestException(`Image trop petite (${coteMin} × ${coteMin} pixels minimum).`);
    }
  }

  private async lireMetadonnees(source: Buffer) {
    try {
      return await sharp(source, { limitInputPixels: LIMITE_PIXELS }).metadata();
    } catch {
      return null;
    }
  }
}