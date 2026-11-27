import { v2 as cloudinary } from 'cloudinary';

export type TaillePhoto = 'miniature' | 'normale';

/**
 * Adresse SIGNÉE d'une photo privée. Le calcul est local (aucun appel réseau) : on peut donc en fabriquer
 * des dizaines par page. La signature est calculée avec ta clé secrète : sans elle, Cloudinary répond 401.
 * Renvoie null s'il n'y a pas de photo, ou si Cloudinary n'est pas configuré.
 */
export function urlPhotoSignee(cle: string | null, taille: TaillePhoto): string | null {
  if (!cle) return null;
  try {
    return cloudinary.url(cle, {
      resource_type: 'image',
      type: 'authenticated',
      sign_url: true,
      secure: true,
      format: 'webp',
      ...(taille === 'miniature' ? { transformation: [{ width: 96, height: 96, crop: 'fill' as const }] } : {}),
    });
  } catch {
    return null;
  }
}