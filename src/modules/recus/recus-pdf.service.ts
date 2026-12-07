import { Injectable } from '@nestjs/common';
import sharp from 'sharp';
import { retirerFondUni } from '../../common/utils/fond-image.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { rendreRecu, type FormatRecu } from './pdf/recu.pdf.js';
import type { SnapshotRecu } from './snapshot-recu.js';

export interface EntreePdf {
  numero: string;
  mention: string;
  annule: boolean;
  motifAnnulation: string | null;
  contenu: SnapshotRecu;
  emisPar: string | null;
}

const DUREE_CACHE_MS = 10 * 60_000; // le logo change rarement : on le garde en mémoire 10 minutes
const TAILLE_MAX_LOGO = 3_000_000; // 3 Mo : un logo plus gros est ignoré (le reçu s'imprime sans logo)

@Injectable()
export class RecusPdfService {
  private readonly logos = new Map<string, { png: Buffer | null; expire: number }>();

  constructor(private readonly prisma: PrismaService) {}

  async generer(e: EntreePdf, format: FormatRecu): Promise<Buffer> {
    const [logo, caissier] = await Promise.all([this.chargerLogo(e.contenu.institut.logoUrl), this.nomCaissier(e)]);
    return rendreRecu(format, {
      numero: e.numero, mention: e.mention, annule: e.annule, motifAnnulation: e.motifAnnulation, contenu: e.contenu, caissier, logo,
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
   * Télécharge le logo (adresse https enregistrée par nous), le convertit en PNG (pdfkit ne lit ni le WebP)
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