import { createHash } from 'node:crypto';

/** L'ETag (version « faible ») d'un contenu : identique tant que le contenu est identique. */
export const etagDe = (texte: string): string => `W/"${createHash('sha1').update(texte).digest('base64url').slice(0, 22)}"`;