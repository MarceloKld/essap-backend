import { randomBytes } from 'node:crypto';
import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { v2 as cloudinary, type UploadApiOptions } from 'cloudinary';

// Organisation des dossiers dans ta médiathèque Cloudinary.
const DOSSIER_LOGOS = 'essap/essap-public/logos'; // images PUBLIQUES
const DOSSIER_PHOTOS = 'essap/essap-prive/etudiants'; // images PRIVÉES (type « authenticated »)

/**
 * Envoi et suppression des images sur Cloudinary. Les clés viennent du .env.
 * Si elles manquent, l'application démarre quand même : seul l'envoi d'image répond « 503 ».
 */
@Injectable()
export class CloudinaryService {
  private readonly journal = new Logger(CloudinaryService.name);
  readonly configure: boolean;

  constructor(config: ConfigService) {
    const cloudName = config.get<string>('CLOUDINARY_CLOUD_NAME');
    const apiKey = config.get<string>('CLOUDINARY_API_KEY');
    const apiSecret = config.get<string>('CLOUDINARY_API_SECRET');
    this.configure = Boolean(cloudName && apiKey && apiSecret);
    if (this.configure) {
      cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });
    }
  }

  /** Logo d'un institut : public. Un institut = un seul logo, remplacé à chaque envoi. */
  televerserLogo(institutId: number, image: Buffer): Promise<{ url: string; idPublic: string }> {
    return this.envoyer(image, {
      folder: DOSSIER_LOGOS,
      public_id: `institut-${institutId}`,
      overwrite: true, // le nouveau logo remplace l'ancien
      invalidate: true, // le cache Cloudinary est vidé
    });
  }

  /**
   * Photo d'un étudiant : PRIVÉE. Le type « authenticated » interdit tout accès sans adresse signée.
   * L'identifiant change à chaque envoi : l'ancienne photo est supprimée, son ancienne adresse ne marche plus.
   */
  async televerserPhoto(institutId: number, etudiantId: string, image: Buffer): Promise<{ idPublic: string }> {
    const { idPublic } = await this.envoyer(image, {
      folder: `${DOSSIER_PHOTOS}/${institutId}`,
      public_id: `${etudiantId}-${randomBytes(4).toString('hex')}`,
      type: 'authenticated',
      overwrite: false,
    });
    return { idPublic };
  }

  /** Supprime un logo (public). */
  async supprimer(idPublic: string): Promise<void> {
    await this.detruire(idPublic, 'upload');
  }

  /** Supprime une photo (privée). */
  async supprimerPhoto(idPublic: string): Promise<void> {
    await this.detruire(idPublic, 'authenticated');
  }

  // ------------------------------------------------------------------ outils privés
  private async envoyer(image: Buffer, options: UploadApiOptions): Promise<{ url: string; idPublic: string }> {
    if (!this.configure) {
      throw new ServiceUnavailableException("Le service d'images n'est pas configuré (Cloudinary).");
    }
    return new Promise((resolve, reject) => {
      cloudinary.uploader
        .upload_stream({ resource_type: 'image', ...options }, (erreur, resultat) => {
          if (erreur || !resultat) {
            this.journal.error(`Échec d'envoi Cloudinary : ${String(erreur?.message ?? erreur)}`);
            reject(new ServiceUnavailableException("L'envoi de l'image a échoué. Réessayez plus tard."));
            return;
          }
          resolve({ url: resultat.secure_url, idPublic: resultat.public_id });
        })
        .end(image);
    });
  }

  private async detruire(idPublic: string, type: 'upload' | 'authenticated'): Promise<void> {
    if (!this.configure) return;
    try {
      await cloudinary.uploader.destroy(idPublic, { type, resource_type: 'image', invalidate: true });
    } catch (erreur) {
      // Une image orpheline coûte très peu : on ne bloque pas l'action de l'utilisateur.
      this.journal.warn(`Suppression Cloudinary impossible (${idPublic}) : ${String(erreur)}`);
    }
  }
}