import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';
import { retirerFondUni } from '../../common/utils/fond-image.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { urlPhotoSignee } from '../medias/urls-medias.js';
import { rendreRecu, type FormatRecu } from './pdf/recu.pdf.js';
import type { SnapshotRecu } from './snapshot-recu.js';

export interface EntreePdf {
  numero: string;
  mention: string;
  annule: boolean;
  motifAnnulation: string | null;
  contenu: SnapshotRecu;
  emisPar: string | null;
  lien: string | null; // « Remplace le reçu R-… » ou « Remplacé par le reçu R-… » (corrections de paiements)
}

const DUREE_CACHE_MS = 10 * 60_000; // le logo change rarement : on le garde en mémoire 10 minutes
const TAILLE_MAX_LOGO = 3_000_000; // 3 Mo : un logo plus gros est ignoré (le reçu s'imprime sans logo)
const TAILLE_MAX_PHOTO = 3_000_000;

@Injectable()
export class RecusPdfService {
  private readonly logos = new Map<string, { png: Buffer | null; expire: number }>();
  private readonly journal = new Logger(RecusPdfService.name);

  constructor(private readonly prisma: PrismaService) {}

  async generer(e: EntreePdf, format: FormatRecu): Promise<Buffer> {
    const [logo, caissier, photo] = await Promise.all([
      this.chargerLogo(e.contenu.institut.logoUrl),
      this.nomCaissier(e),
      this.chargerPhoto(e.contenu.paiement.id),
    ]);
    return rendreRecu(format, {
      numero: e.numero, mention: e.mention, annule: e.annule, motifAnnulation: e.motifAnnulation, contenu: e.contenu, caissier, logo, photo, lien: e.lien,
    });
  }

  /** Les reçus récents gardent le nom du caissier dans leur instantané ; les plus anciens le retrouvent ici. */
  private async nomCaissier(e: EntreePdf): Promise<string | null> {
    if (e.contenu.caissier?.nom) return e.contenu.caissier.nom;
    if (!e.emisPar) return null;
    const u = await this.prisma.utilisateur.findFirst({ where: { id: e.emisPar }, select: { nom: true, postnom: true, prenom: true } });
    return u ? [u.nom, u.postnom, u.prenom].filter(Boolean).join(' ') : null;
  }

  /**
   * LA PHOTO DE L'ÉTUDIANT, pour que le surveillant vérifie son identité.
   * Elle est lue à l'impression (la photo ACTUELLE), réduite en JPEG 300x300, et JAMAIS conservée :
   * ni dans l'instantané du reçu, ni dans un cache. Sans photo, ou si le stockage ne répond pas : null
   * (le reçu affiche « Photo non disponible ») et un avertissement est écrit dans le journal du serveur.
   */
  private async chargerPhoto(paiementId: string): Promise<Buffer | null> {
    const p = await this.prisma.paiement.findFirst({ where: { id: paiementId }, select: { etudiant: { select: { photoCle: true } } } });
    const url = urlPhotoSignee(p?.etudiant.photoCle ?? null, 'normale');
    if (!url) return null; // aucune photo enregistrée pour cet étudiant
    if (!url.startsWith('https://')) {
      this.journal.warn(`Photo ignorée (adresse non sécurisée) pour le paiement ${paiementId}`);
      return null;
    }
    try {
      const reponse = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!reponse.ok) {
        this.journal.warn(`Photo illisible (HTTP ${reponse.status}) pour le paiement ${paiementId}`);
        return null;
      }
      const brut = Buffer.from(await reponse.arrayBuffer());
      if (brut.length === 0 || brut.length > TAILLE_MAX_PHOTO) return null;
      return await sharp(brut).rotate().resize(300, 300, { fit: 'cover' }).jpeg({ quality: 82 }).toBuffer();
    } catch (erreur) {
      this.journal.warn(`Photo indisponible pour le paiement ${paiementId} : ${erreur instanceof Error ? erreur.message : String(erreur)}`);
      return null;
    }
  }

  /**
   * Télécharge le logo (adresse https enregistrée par nous), le convertit en PNG (pdfkit ne lit pas le WebP)
   * et retire son fond uni. En cas de problème, le reçu s'imprime simplement SANS logo.
   */
  private async chargerLogo(url: string | null): Promise<Buffer | null> {
    if (!url || !url.startsWith('https://')) return null;
    const memo = this.logos.get(url);
    if (memo && memo.expire > Date.now()) return memo.png;

    let png: Buffer | null = null;
    try {
      const reponse = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (reponse.ok) {
        const brut = Buffer.from(await reponse.arrayBuffer());
        if (brut.length > 0 && brut.length <= TAILLE_MAX_LOGO) {
          png = await retirerFondUni(await sharp(brut).png().toBuffer());
        }
      }
    } catch {
      png = null;
    }
    // Un échec est retenu 30 secondes seulement : on réessaiera vite
    this.logos.set(url, { png, expire: Date.now() + (png ? DUREE_CACHE_MS : 30_000) });
    return png;
  }
}