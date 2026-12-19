/**
 * COMMENT LE SITE SAIT « QUEL INSTITUT » ? Trois cas, du plus simple au plus général :
 *  1. Site d'UN seul établissement : NEXT_PUBLIC_INSTITUT_CODE=ESSAP dans .env.local. Aucun choix pour le visiteur.
 *  2. Plusieurs établissements, lien direct : /inscription/ESSAP (le code est dans l'adresse).
 *  3. Plusieurs établissements, page de choix : /inscription affiche lireInstituts() ; un clic mène à /inscription/<code>.
 * Le serveur ne fait confiance qu'à ce code (jamais à un identifiant numérique) et refuse un code inconnu avec un 404.
 */
export const CODE_INSTITUT_DU_SITE: string | null = process.env.NEXT_PUBLIC_INSTITUT_CODE?.trim().toUpperCase() || null;

/** Le code à utiliser : celui du site s'il est dédié à un établissement, sinon celui de l'adresse (ou null : afficher le choix). */
export function resoudreCodeInstitut(codeDansLAdresse?: string): string | null {
  if (CODE_INSTITUT_DU_SITE) return CODE_INSTITUT_DU_SITE;
  const code = codeDansLAdresse?.trim().toUpperCase();
  return code && /^[A-Z0-9_-]{2,20}$/.test(code) ? code : null;
}